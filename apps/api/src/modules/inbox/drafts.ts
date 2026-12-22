// From a stored attachment to a receipt draft (RCP-13, RCP-15): an e-invoice – an XML file or the
// XML embedded in a PDF (ZUGFeRD / Factur-X) – fills the draft from its structured data
// (R-KU-05); any other file becomes an empty draft. Never more than a draft: finalizing and
// allocating stay with a person. Each attachment is done once: only `pending` and `failed` ones
// are looked at, under a row lock.
//
// docs/security.md §10:
// - The AI reads such a draft on its own only when the sender address is stored at a contact,
//   and only within the inbox's share of the monthly limit (`ai/public.ts`). Anyone else's mail
//   waits for "Mit KI lesen" by hand.
// - An e-invoice naming an IBAN that differs from the one stored at its contact – or, when the
//   contact has none stored, from one an earlier e-invoice of it named – gets a warning that
//   stays until somebody confirms it (`items.ts`). The IBAN is never stored at the contact.
import {
  inboxEvents,
  normalizeIban,
  type EInvoiceReadFinding,
  type InboxAiReading,
  type InboxItemState,
} from '@billjack/contracts';
import {
  readEInvoiceFile,
  receiptDraftFromEInvoice,
  type EInvoice,
} from '@billjack/domain/e-invoice';
import { AppError, files, type Ctx } from '../../kernel/index.ts';
import { queueInboxReading, receiptReadingInUse } from '../ai/public.ts';
import { findContactsByIban, getContact } from '../contacts/public.ts';
import { createDraftFromFile } from '../receipts/public.ts';
import * as repo from './repo.ts';

/** The contact the seller is, found by the IBAN to pay to – only when exactly one has it. */
async function contactOf(ctx: Ctx, invoice: EInvoice): Promise<string | null> {
  if (invoice.payeeIban === null) return null;
  const found = await findContactsByIban(ctx, invoice.payeeIban);
  const [only] = found;
  return found.length === 1 && only ? only.id : null;
}

const IBAN = /^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/;

/** The IBAN to pay to, normalised; `null` when the invoice names none (or nothing like one). */
function payeeIbanOf(invoice: EInvoice): string | null {
  if (invoice.payeeIban === null) return null;
  const iban = normalizeIban(invoice.payeeIban);
  return IBAN.test(iban) ? iban : null;
}

/**
 * Whether the IBAN is new for the contact the mail came from: the contact has other IBANs stored,
 * or none stored while an earlier e-invoice of it named another one. Read-only.
 */
async function bankDetailsChanged(
  ctx: Ctx,
  row: repo.AttachmentRow,
  senderContactId: string,
  iban: string,
): Promise<boolean> {
  const contact = await getContact(ctx, senderContactId);
  if (!contact) return false;
  const stored = contact.bankAccounts.map((account) => normalizeIban(account.iban));
  if (stored.length > 0) return !stored.includes(iban);
  const seen = await repo.ibansSeenFor(ctx, senderContactId, row.id);
  return seen.some((earlier) => earlier !== iban);
}

/** Whether and how the AI reads a draft without an e-invoice (see the head comment). */
async function aiReadingOf(
  ctx: Ctx,
  message: repo.MessageRow,
  receiptId: string,
): Promise<InboxAiReading | null> {
  if (!message.senderKnown) {
    return (await receiptReadingInUse(ctx)) ? 'unknown_sender' : null;
  }
  const outcome = await queueInboxReading(ctx, receiptId);
  return outcome === 'off' ? null : outcome;
}

async function moveOn(
  ctx: Ctx,
  row: repo.AttachmentRow,
  to: InboxItemState,
  update: Omit<repo.AttachmentUpdate, 'state'>,
  summary: string,
): Promise<void> {
  await repo.updateAttachment(ctx, row.id, { ...update, state: to });
  const receiptId = update.receiptId === undefined ? row.receiptId : update.receiptId;
  await ctx.emit(
    inboxEvents.InboxItemStateChanged,
    { itemId: row.id, messageId: row.messageId, from: row.state, to, receiptId },
    { entity: { type: 'inbound_attachment', id: row.id }, summary },
  );
}

async function draftOne(
  ctx: Ctx,
  row: repo.AttachmentRow,
  message: repo.MessageRow,
): Promise<void> {
  if (row.fileId === null) return;
  const { ref, bytes } = await files.read(ctx, row.fileId);
  const reading = readEInvoiceFile(ref.mime, bytes);

  let findings: EInvoiceReadFinding[] = reading === 'unreadable' ? ['unreadable'] : [];
  let content = null;
  let bank: { payeeIban: string | null; bankWarning: boolean } = {
    payeeIban: null,
    bankWarning: false,
  };
  if (reading !== null && reading !== 'unreadable') {
    const payeeIban = payeeIbanOf(reading.invoice);
    // The contact the mail came from comes first; otherwise the one with the invoice's IBAN.
    const senderContactId = message.senderContactId;
    const draft = receiptDraftFromEInvoice(reading.invoice, {
      direction: 'expense',
      contactId: senderContactId ?? (await contactOf(ctx, reading.invoice)),
    });
    content = draft.content;
    findings = [...draft.findings];
    bank = {
      payeeIban,
      bankWarning:
        payeeIban !== null &&
        senderContactId !== null &&
        (await bankDetailsChanged(ctx, row, senderContactId, payeeIban)),
    };
  }
  const eInvoice =
    reading !== null && reading !== 'unreadable'
      ? { eInvoiceSyntax: reading.invoice.syntax, eInvoiceEmbedded: reading.embedded }
      : {};
  const source = reading !== null && reading !== 'unreadable' ? 'e_invoice' : 'email';

  let receiptId: string;
  try {
    receiptId = (
      await createDraftFromFile(ctx, { fileId: row.fileId, source, direction: 'expense', content })
    ).id;
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    if (content === null || error.code !== 'VALIDATION_FAILED') {
      // Expected refusals (e.g. the file vanished) – the run tries again later.
      if (row.state !== 'failed') {
        await moveOn(ctx, row, 'failed', {}, 'Beleg-Entwurf aus E-Mail-Anhang nicht angelegt');
      }
      return;
    }
    // What the e-invoice says cannot be saved as it is: an empty draft, the file stays the original.
    receiptId = (
      await createDraftFromFile(ctx, {
        fileId: row.fileId,
        source,
        direction: 'expense',
        content: null,
      })
    ).id;
    findings = [...new Set<EInvoiceReadFinding>([...findings, 'unreadable'])];
  }
  const aiReading = source === 'email' ? await aiReadingOf(ctx, message, receiptId) : null;
  await moveOn(
    ctx,
    row,
    'draft',
    { receiptId, findings, ...eInvoice, ...bank, aiReading },
    source === 'e_invoice'
      ? bank.bankWarning
        ? 'Beleg-Entwurf aus E-Rechnung angelegt – andere Bankverbindung als bisher'
        : 'Beleg-Entwurf aus E-Rechnung angelegt'
      : 'Beleg-Entwurf aus E-Mail-Anhang angelegt',
  );
}

/** Makes the drafts of a mail's attachments that are still waiting. Repeatable. */
export async function draftAttachmentsOf(ctx: Ctx, messageId: string): Promise<void> {
  const rows = await repo.lockAttachmentsOf(ctx, messageId, ['pending', 'failed']);
  if (rows.length === 0) return;
  const message = await repo.findMessage(ctx, messageId);
  if (!message) return;
  for (const row of rows) {
    await draftOne(ctx, row, message);
  }
}

/** The AI did not read an entry it was asked to read on its own – the entry says why. */
export async function automaticReadingSkipped(
  ctx: Ctx,
  receiptId: string,
  reason: 'share_used' | 'limit_reached' | 'unavailable',
): Promise<void> {
  for (const row of await repo.lockAttachmentsOfReceipt(ctx, receiptId)) {
    if (row.aiReading !== 'queued') continue;
    await repo.updateAttachment(ctx, row.id, {
      aiReading: reason === 'unavailable' ? null : reason,
    });
  }
}

/** A receipt was finalized or its draft discarded: the attachment follows. */
export async function followReceipt(
  ctx: Ctx,
  receiptId: string,
  to: 'finalized' | 'discarded',
): Promise<void> {
  for (const row of await repo.lockAttachmentsOfReceipt(ctx, receiptId)) {
    if (row.state !== 'draft') continue;
    await moveOn(
      ctx,
      row,
      to,
      to === 'discarded' ? { receiptId: null } : {},
      to === 'finalized' ? 'Eingang als Beleg festgeschrieben' : 'Entwurf eines Eingangs verworfen',
    );
  }
}

/** For `items.ts`: the same state change with its event. */
export { moveOn };
