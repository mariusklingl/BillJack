// The list "Eingang" (RCP-15): one entry per attachment, with where it came from (sender address,
// shortened subject, date, folder) – everything from a mail is shown as text only. Discarding an
// entry discards its draft, too; a finalized receipt stays as it is. A warning about changed bank
// details stays until a person confirms having checked them.
import {
  inboxEvents,
  type EInvoiceReadFinding,
  type InboxItem,
  type InboxItemListQuery,
  type InboxItemPage,
} from '@billjack/contracts';
import { z } from 'zod';
import { AppError, fileResponse, files, notFound, type Ctx } from '../../kernel/index.ts';
import { discardReceiptDraft } from '../receipts/public.ts';
import { moveOn } from './drafts.ts';
import { itemStateConflict, noBankCheck } from './errors.ts';
import * as repo from './repo.ts';

export function toItem({ attachment, message }: repo.ItemRow): InboxItem {
  return {
    id: attachment.id,
    state: attachment.state,
    fileName: attachment.fileName,
    sizeBytes: attachment.sizeBytes,
    skipReason: attachment.skipReason,
    fileId: attachment.fileId,
    receiptId: attachment.receiptId,
    eInvoice:
      attachment.eInvoiceSyntax !== null && attachment.eInvoiceEmbedded !== null
        ? { syntax: attachment.eInvoiceSyntax, embedded: attachment.eInvoiceEmbedded }
        : null,
    findings: attachment.findings as EInvoiceReadFinding[],
    aiReading: attachment.aiReading,
    bankCheck:
      attachment.bankWarning && attachment.payeeIban !== null
        ? {
            payeeIban: attachment.payeeIban,
            confirmedAt: attachment.bankConfirmedAt?.toISOString() ?? null,
          }
        : null,
    message: {
      id: message.id,
      fromAddress: message.fromAddress,
      knownSender: message.senderKnown,
      subject: message.subject,
      sentAt: message.sentAt?.toISOString() ?? null,
      receivedAt: message.receivedAt.toISOString(),
      folder: message.folder,
    },
    createdAt: attachment.createdAt.toISOString(),
    updatedAt: attachment.updatedAt.toISOString(),
  };
}

// An opaque cursor: the view it was made for and the ID of the last entry.
const cursorSchema = z.object({ v: z.string(), id: z.uuid() });

const invalidCursor = (): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
    issues: [{ path: 'cursor', message: 'Invalid cursor' }],
  });

function decodeCursor(raw: string, view: string): string {
  let parsed: z.infer<typeof cursorSchema>;
  try {
    parsed = cursorSchema.parse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
  } catch {
    throw invalidCursor();
  }
  if (parsed.v !== view) throw invalidCursor();
  return parsed.id;
}

const encodeCursor = (id: string, view: string): string =>
  Buffer.from(JSON.stringify({ v: view, id }), 'utf8').toString('base64url');

/** `GET /inbox/items` – newest first, with the counts of the tabs. */
export async function listItems(ctx: Ctx, query: InboxItemListQuery): Promise<InboxItemPage> {
  const afterId = query.cursor ? decodeCursor(query.cursor, query.view) : null;
  const rows = await repo.listItems(ctx, query.view, afterId, query.limit);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  const byState = await repo.countByState(ctx);
  const sum = (view: 'open' | 'skipped' | 'done') =>
    (repo.statesOfView(view) ?? []).reduce((total, state) => total + (byState[state] ?? 0), 0);
  return {
    items: page.map(toItem),
    ...(rows.length > query.limit && last
      ? { nextCursor: encodeCursor(last.attachment.id, query.view) }
      : {}),
    counts: { open: sum('open'), skipped: sum('skipped'), done: sum('done') },
  };
}

async function requireItem(ctx: Ctx, id: string): Promise<repo.ItemRow> {
  const row = await repo.findItem(ctx, id);
  if (!row) throw notFound('Inbox item');
  return row;
}

/** `GET /inbox/items/:id` */
export async function getItem(ctx: Ctx, id: string): Promise<InboxItem> {
  return toItem(await requireItem(ctx, id));
}

/**
 * `POST /inbox/items/:id/dismiss` – the entry is done without a receipt. A waiting draft is
 * discarded with it. Finalized or already discarded → `INBOX_ITEM_STATE_CONFLICT`.
 */
export async function dismissItem(ctx: Ctx, id: string): Promise<InboxItem> {
  const row = await repo.lockAttachment(ctx, id);
  if (!row) throw notFound('Inbox item');
  if (row.state === 'finalized' || row.state === 'discarded') throw itemStateConflict(row.state);
  if (row.state === 'draft' && row.receiptId !== null) {
    try {
      await discardReceiptDraft(ctx, row.receiptId);
    } catch (error) {
      // Finalized in the meantime: the receipt stays, so does the entry.
      if (error instanceof AppError && error.code === 'IMMUTABLE') {
        throw itemStateConflict('finalized');
      }
      if (!(error instanceof AppError && error.code === 'NOT_FOUND')) throw error;
    }
  }
  await moveOn(ctx, row, 'discarded', { receiptId: null }, 'Eingang verworfen');
  return getItem(ctx, id);
}

/** `GET /inbox/items/:id/file` – the stored original, only through the kernel's safe delivery. */
export async function fileOfItem(ctx: Ctx, id: string, download: boolean): Promise<Response> {
  const { attachment } = await requireItem(ctx, id);
  if (attachment.fileId === null) throw notFound('File');
  return fileResponse(await files.read(ctx, attachment.fileId), download ? 'attachment' : 'inline');
}

/**
 * `POST /inbox/items/:id/confirm-bank-details` – a person confirms that the bank details the
 * e-invoice names were checked by a second way (phone, known contact). Once; repeating it changes
 * nothing. Without a warning → `INBOX_NO_BANK_CHECK`. The IBAN is not stored at the contact.
 */
export async function confirmBankDetails(ctx: Ctx, id: string): Promise<InboxItem> {
  const row = await repo.lockAttachment(ctx, id);
  if (!row) throw notFound('Inbox item');
  if (!row.bankWarning) throw noBankCheck();
  if (row.bankConfirmedAt === null) {
    await repo.updateAttachment(ctx, row.id, {
      bankConfirmedAt: ctx.clock.now(),
      bankConfirmedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null,
    });
    await ctx.emit(
      inboxEvents.InboxBankDetailsConfirmed,
      { itemId: row.id, receiptId: row.receiptId },
      {
        entity: { type: 'inbound_attachment', id: row.id },
        summary: 'Abweichende Bankverbindung geprüft und bestätigt',
      },
    );
  }
  return getItem(ctx, id);
}
