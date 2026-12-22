// Reading receipts with the AI (RCP-14). A job after the upload – only when the capability is
// switched on, a key is stored and the transfer was agreed to – sends the file, the direction and
// the names and IDs of the categories to the provider; never contacts, never other receipts. The
// answer is checked like user input (`kernel/ai`), the other side is matched with the contacts
// locally, and the result is stored as a suggestion. The receipt itself is not touched: it is
// filled only when a person accepts the suggestion (`decisions.ts`).
//
// Attachments of the mailbox inbox are read only on the inbox's request for a known sender, and
// within the inbox's share of the monthly limit (`queueInboxReading`).
//
// Order of the stages (docs/architecture.md §7): e-invoice data → rules → AI.
// This job is the AI stage.
import {
  aiEvents,
  MAX_AI_FILE_BYTES,
  type AiAutomaticSkipReason,
  type AiReceiptBlocker,
  type AiReceiptState,
  type Receipt,
} from '@billjack/contracts';
import {
  aiCapabilityRegister,
  files,
  notFound,
  runCapability,
  type Ctx,
  type ReceiptFileMime,
} from '../../kernel/index.ts';
import { listCategories } from '../categories/public.ts';
import { searchContacts } from '../contacts/public.ts';
import { getReceipt } from '../receipts/public.ts';
import { inboxShareOf, runCall } from './calls.ts';
import type { AiDeps } from './deps.ts';
import { fileUnsuitable, subjectNotEditable } from './errors.ts';
import { gateOf, requireOpen } from './gate.ts';
import { extractReceiptJobRef } from './job-ref.ts';
import * as repo from './repo.ts';
import { storeSuggestion, toSuggestion } from './suggestions.ts';

const MIMES: readonly string[] = ['application/pdf', 'image/png', 'image/jpeg'];
const isReceiptMime = (mime: string): mime is ReceiptFileMime => MIMES.includes(mime);

/** Why this receipt cannot be read (independent of the settings); `null`: it can. */
function receiptBlocker(receipt: Receipt): AiReceiptBlocker | null {
  if (receipt.status !== 'draft') return 'not_draft';
  if (receipt.file === null || !isReceiptMime(receipt.file.mime)) return 'file_missing';
  if (receipt.file.sizeBytes > MAX_AI_FILE_BYTES) return 'file_too_large';
  return null;
}

const subjectOf = (receiptId: string) => ({ type: 'receipt' as const, id: receiptId });

/** `GET /ai/receipts/:id` – what the suggestion slot of the receipt editor shows. Never writes. */
export async function receiptState(ctx: Ctx, receiptId: string): Promise<AiReceiptState> {
  const receipt = await getReceipt(ctx, receiptId);
  if (!receipt) throw notFound('Receipt');
  const gate = await gateOf(ctx, 'receipt_extraction');
  const suggestion = await repo.currentSuggestionFor(
    ctx,
    'receipt_extraction',
    subjectOf(receiptId),
  );
  const call = await repo.lastCallFor(ctx, 'receipt_extraction', subjectOf(receiptId));
  return {
    enabled: gate.open || gate.blocker !== 'disabled',
    blocker: gate.open ? receiptBlocker(receipt) : gate.blocker,
    suggestion: suggestion ? toSuggestion(suggestion) : null,
    lastCall: call
      ? {
          status: call.status,
          failure: call.failureKind,
          occurredAt: call.occurredAt.toISOString(),
        }
      : null,
  };
}

/** Queues reading the receipt; at most one pending job per receipt. */
async function enqueue(ctx: Ctx, receiptId: string, inboxAutomatic = false): Promise<void> {
  await ctx.enqueue(
    extractReceiptJobRef,
    { receiptId, ...(inboxAutomatic ? { inboxAutomatic: true } : {}) },
    { singletonKey: `${extractReceiptJobRef.name}:${receiptId}` },
  );
}

/**
 * `POST /ai/receipts/:id/extract` – reads the receipt (again), e.g. after its file was replaced.
 * Every reason why not is an error before anything is queued.
 */
export async function requestExtraction(ctx: Ctx, receiptId: string): Promise<AiReceiptState> {
  const receipt = await getReceipt(ctx, receiptId);
  if (!receipt) throw notFound('Receipt');
  await requireOpen(ctx, 'receipt_extraction');
  const blocker = receiptBlocker(receipt);
  if (blocker === 'not_draft') throw subjectNotEditable();
  if (blocker === 'file_missing' || blocker === 'file_too_large') throw fileUnsuitable(blocker);
  await enqueue(ctx, receiptId);
  return receiptState(ctx, receiptId);
}

/** After an upload: queue reading only when the capability may be used now. */
export async function onReceiptUploaded(ctx: Ctx, receiptId: string): Promise<void> {
  const gate = await gateOf(ctx, 'receipt_extraction');
  if (!gate.open) return;
  await enqueue(ctx, receiptId);
}

/** What happened to an attachment of the inbox the inbox asked to be read on its own. */
export type InboxReadingOutcome = 'queued' | 'share_used' | 'limit_reached' | 'off';

/**
 * The inbox asks for a draft from a mail of a known sender to be read: only
 * when the capability may be used and the inbox's share of the monthly limit is not used up. The
 * job checks both again under the lock right before the call – several attachments queued at once
 * cannot exceed the share.
 */
export async function queueInboxReading(ctx: Ctx, receiptId: string): Promise<InboxReadingOutcome> {
  const gate = await gateOf(ctx, 'receipt_extraction');
  if (!gate.open) return gate.blocker === 'limit_reached' ? 'limit_reached' : 'off';
  if ((await inboxShareOf(ctx, gate.row)).reached) return 'share_used';
  await enqueue(ctx, receiptId, true);
  return 'queued';
}

/** Whether reading receipts is in use at all (switched on, key, agreement) – limits aside. */
export async function receiptReadingInUse(ctx: Ctx): Promise<boolean> {
  const gate = await gateOf(ctx, 'receipt_extraction');
  return gate.open || gate.blocker === 'limit_reached';
}

/** An automatic reading for the inbox did not happen when its turn came – the inbox shows why. */
async function automaticReadingSkipped(
  ctx: Ctx,
  receiptId: string,
  reason: AiAutomaticSkipReason,
): Promise<void> {
  await ctx.emit(
    aiEvents.AiAutomaticReadingSkipped,
    { receiptId, reason },
    {
      entity: { type: 'receipt', id: receiptId },
      summary:
        reason === 'share_used'
          ? 'Beleg aus dem Posteingang nicht mit KI gelesen: Anteil des Posteingangs verbraucht'
          : reason === 'limit_reached'
            ? 'Beleg aus dem Posteingang nicht mit KI gelesen: Monatskontingent erreicht'
            : 'Beleg aus dem Posteingang nicht mit KI gelesen: Belege lesen ist aus',
    },
  );
}

/** The contact whose name is exactly the other side (case does not matter), if exactly one. */
async function matchContact(ctx: Ctx, name: string | null): Promise<string | null> {
  if (name === null) return null;
  const wanted = name.toLocaleLowerCase('de');
  const found = await searchContacts(ctx, { q: name, limit: 20 });
  const exact = found.filter((contact) => contact.displayName.toLocaleLowerCase('de') === wanted);
  const [only] = exact;
  return exact.length === 1 && only ? only.id : null;
}

/**
 * The job: reads the receipt and stores the suggestion. Everything is checked again – the
 * settings or the receipt may have changed since it was queued; then it ends without a call.
 */
export async function extractReceipt(
  ctx: Ctx,
  deps: AiDeps,
  receiptId: string,
  options: { inboxAutomatic?: boolean } = {},
): Promise<void> {
  const inboxAutomatic = options.inboxAutomatic === true;
  const gate = await gateOf(ctx, 'receipt_extraction');
  if (!gate.open) {
    if (inboxAutomatic) {
      await automaticReadingSkipped(
        ctx,
        receiptId,
        gate.blocker === 'limit_reached' ? 'limit_reached' : 'unavailable',
      );
    }
    return;
  }
  const receipt = await getReceipt(ctx, receiptId);
  if (!receipt || receiptBlocker(receipt) !== null || receipt.file === null) return;
  const { ref, bytes } = await files.read(ctx, receipt.file.id);
  if (!isReceiptMime(ref.mime) || bytes.byteLength > MAX_AI_FILE_BYTES) return;

  const categories = await listCategories(ctx, { direction: receipt.direction });
  const input = {
    file: { mime: ref.mime, bytes },
    direction: receipt.direction,
    categories: categories.map((category) => ({ id: category.id, name: category.name })),
    today: ctx.clock.today(),
  };
  const outcome = await runCall(ctx, deps, gate.row, {
    purpose: 'receipt_extraction',
    subject: subjectOf(receiptId),
    inboxAutomatic,
    run: (provider) =>
      runCapability(provider, gate.row.model, aiCapabilityRegister.receipt_extraction, input),
  });
  if (inboxAutomatic && (outcome.status === 'share_used' || outcome.status === 'limit_reached')) {
    await automaticReadingSkipped(ctx, receiptId, outcome.status);
    return;
  }
  if (outcome.status !== 'ok') return;

  const draft = outcome.result;
  const contactId = await matchContact(ctx, draft.proposal.counterpartyName);
  await storeSuggestion(ctx, {
    capability: 'receipt_extraction',
    model: gate.row.model,
    callId: outcome.callId,
    subject: subjectOf(receiptId),
    draft: { ...draft, proposal: { ...draft.proposal, contactId } },
  });
}
