// What other modules may use from receipts: the allocation module (read, open receipts,
// payments) and drafts made from a bank line. Payments change only the open amount and the status
// – never the content of a finalized receipt (R-BEL-03).
import {
  receiptEvents,
  type Receipt,
  type ReceiptDirection,
  type ReceiptDraftContent,
  type ReceiptListItem,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { foreignRate, receiptStatus } from '@billjack/domain';
import { and, asc, eq, isNotNull, like, ne } from 'drizzle-orm';
import { AppError } from '../../kernel/index.ts';
import type { Ctx } from '../../kernel/index.ts';
import { alreadyCancelled, notFinalizedError, openAmountExceeded } from './errors.ts';
import { openReceipts } from './list.ts';
import * as repo from './repo.ts';
import {
  createDraftFromTransaction as fromTransaction,
  createDraftWithFile,
  discardDraft,
  receiptOf,
  requireReceipt,
  requireRow,
  updateDraft,
} from './service.ts';

/** The receipt (drafts and cancelled ones too); `null` if unknown in this workspace. */
export async function getReceipt(ctx: Ctx, id: string): Promise<Receipt | null> {
  const row = await repo.findRow(ctx, id);
  return row ? receiptOf(ctx, row) : null;
}

export interface OpenReceiptFilter {
  readonly direction?: ReceiptDirection;
  readonly contactId?: string;
}

/** Finalized receipts with an open amount (`open`, `partially_paid`), earliest due first. */
export function listOpenReceipts(
  ctx: Ctx,
  filter: OpenReceiptFilter = {},
): Promise<ReceiptListItem[]> {
  return openReceipts(ctx, filter);
}

/**
 * A draft prefilled from a bank line (RCP-09), the same as `POST /receipts` with
 * `source: "transaction"`. Unknown line → `NOT_FOUND`; allocated or ignored →
 * `RECEIPT_TRANSACTION_NOT_OPEN`.
 */
export function createDraftFromTransaction(ctx: Ctx, transactionId: string): Promise<Receipt> {
  return fromTransaction(ctx, transactionId);
}

/**
 * Saves the whole content of a draft, the same as `PUT /receipts/:id` – for the AI module, which
 * fills a draft when a person accepts a suggestion. Finalized →
 * `IMMUTABLE`; changed since `revision` → `RECEIPT_DRAFT_STALE`; the checks of saving
 * apply unchanged.
 */
export function updateReceiptDraft(
  ctx: Ctx,
  id: string,
  revision: number,
  content: ReceiptDraftContent,
): Promise<Receipt> {
  return updateDraft(ctx, id, revision, content);
}

export interface DraftFromFile {
  /** A file stored in this workspace through `files.store`. */
  readonly fileId: string;
  /** `email`: an attachment of a mail; `e_invoice`: read from an e-invoice (RCP-13). */
  readonly source: 'email' | 'e_invoice';
  readonly direction: ReceiptDirection;
  /** Prefilled content (deterministic, from an e-invoice); `null`: an empty draft. */
  readonly content: ReceiptDraftContent | null;
}

/**
 * A draft with a stored file – for the inbox. Raises `receipt.draft_created`
 * with the source, so the AI reading (7.1) can take over. Unknown file → `NOT_FOUND`; a content
 * that saving would refuse → `VALIDATION_FAILED` with the field.
 */
export function createDraftFromFile(ctx: Ctx, input: DraftFromFile): Promise<Receipt> {
  return createDraftWithFile(ctx, input);
}

/**
 * Discards a draft, the same as `DELETE /receipts/:id` – for the inbox, when a person discards an
 * entry whose draft is still open. Finalized → `IMMUTABLE`; unknown → `NOT_FOUND`.
 */
export function discardReceiptDraft(ctx: Ctx, id: string): Promise<void> {
  return discardDraft(ctx, id);
}

const amountInvalid = (): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
    issues: [{ path: 'cents', message: 'Expected a positive integer' }],
  });

async function changeOpenAmount(ctx: Ctx, receiptId: string, delta: number): Promise<Receipt> {
  const row = await requireRow(ctx, receiptId, { lock: true });
  if (row.finalizedAt === null) throw notFinalizedError();
  if (row.cancelledAt !== null) throw alreadyCancelled();
  const openCents = row.openCents + delta;
  if (openCents < 0 || openCents > row.grossCents) throw openAmountExceeded();
  const status = receiptStatus({ grossCents: row.grossCents, openCents, cancelled: false });
  await repo.setOpenAmount(ctx, receiptId, openCents, status);
  const entity = { type: 'receipt', id: receiptId };
  await ctx.emit(
    receiptEvents.ReceiptOpenAmountChanged,
    { receiptId, openCents, status },
    {
      entity,
      summary: 'Offener Betrag eines Belegs geändert',
      diff: { openCents: { from: row.openCents, to: openCents } },
    },
  );
  if (openCents === 0 && row.openCents !== 0) {
    await ctx.emit(
      receiptEvents.ReceiptPaid,
      { receiptId, direction: row.direction, grossCents: row.grossCents },
      { entity, summary: 'Beleg bezahlt' },
    );
  }
  return requireReceipt(ctx, receiptId);
}

/**
 * A payment lowers the open amount by `cents` (> 0). Below 0 → `RECEIPT_OPEN_AMOUNT_EXCEEDED`,
 * nothing changes; a draft → `RECEIPT_NOT_FINALIZED`; a cancelled receipt →
 * `RECEIPT_ALREADY_CANCELLED`.
 */
export async function applyPayment(ctx: Ctx, receiptId: string, cents: number): Promise<Receipt> {
  if (!Number.isSafeInteger(cents) || cents <= 0) throw amountInvalid();
  return changeOpenAmount(ctx, receiptId, -cents);
}

/**
 * R-BEL-05: a receipt in foreign currency is settled by the EUR amount of its payments, not by the
 * EUR amount estimated when it was entered. `paidCents` is what the payments on it come to now.
 *
 * - `paidInFull`: the person confirmed the receipt is paid – nothing is open, whatever the
 *   difference to the estimate (no rest from the rate, no write-off); the rate is that of the
 *   payments (`exchangeRateSource = 'payment'`).
 * - otherwise (a payment released): open is the estimate minus what is still paid, at least 0;
 *   the rate is the estimated one again.
 *
 * Only for a finalized, not cancelled receipt with an original amount; else `VALIDATION_FAILED`.
 */
export async function settleForeignPayment(
  ctx: Ctx,
  receiptId: string,
  input: { readonly paidCents: number; readonly paidInFull: boolean },
): Promise<Receipt> {
  if (!Number.isSafeInteger(input.paidCents) || input.paidCents < 0) throw amountInvalid();
  const row = await requireRow(ctx, receiptId, { lock: true });
  if (row.finalizedAt === null) throw notFinalizedError();
  if (row.cancelledAt !== null) throw alreadyCancelled();
  if (row.originalAmountCents === null) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
      issues: [{ path: 'paidInFull', message: 'Only a receipt in foreign currency' }],
    });
  }
  const settled = input.paidInFull && input.paidCents > 0;
  const openCents = settled
    ? 0
    : Math.min(row.grossCents, Math.max(0, row.grossCents - input.paidCents));
  const exchangeRate = settled
    ? foreignRate(row.originalAmountCents, input.paidCents)
    : foreignRate(row.originalAmountCents, row.grossCents);
  const exchangeRateSource = settled ? 'payment' : 'estimated';
  const status = receiptStatus({ grossCents: row.grossCents, openCents, cancelled: false });
  await repo.setForeignSettlement(ctx, receiptId, {
    openCents,
    status,
    exchangeRate,
    exchangeRateSource,
  });
  const entity = { type: 'receipt', id: receiptId };
  await ctx.emit(
    receiptEvents.ReceiptOpenAmountChanged,
    { receiptId, openCents, status },
    {
      entity,
      summary: settled
        ? 'Beleg in Fremdwährung als vollständig bezahlt bestätigt'
        : 'Offener Betrag eines Belegs geändert',
      diff: {
        openCents: { from: row.openCents, to: openCents },
        exchangeRate: { from: row.exchangeRate, to: exchangeRate },
        exchangeRateSource: { from: row.exchangeRateSource, to: exchangeRateSource },
      },
    },
  );
  if (openCents === 0 && row.openCents !== 0) {
    await ctx.emit(
      receiptEvents.ReceiptPaid,
      { receiptId, direction: row.direction, grossCents: row.grossCents },
      { entity, summary: 'Beleg bezahlt' },
    );
  }
  return requireReceipt(ctx, receiptId);
}

/** Takes a payment back: raises the open amount by `cents` (> 0), never above the total. */
export async function revertPayment(ctx: Ctx, receiptId: string, cents: number): Promise<Receipt> {
  if (!Number.isSafeInteger(cents) || cents <= 0) throw amountInvalid();
  return changeOpenAmount(ctx, receiptId, cents);
}

// ── reports ──────────────────────────────────────────────────────────────

/** How many drafts carry a receipt date between `from` and `to`. */
export function countDraftsDated(
  ctx: Ctx,
  period: { readonly from: string; readonly to: string },
): Promise<number> {
  return repo.countDraftsDated(ctx, period.from, period.to);
}

/**
 * Finalized, not cancelled receipts whose § 13b tax is declared in a quarter of `year`
 * (R-KU-09): base and tax as calculated when finalizing; `provisional` marks a base in foreign
 * currency without the BMF monthly rate (R-BEL-05) – a sum over such rows is provisional too.
 */
export function listReverseChargeOfYear(ctx: Ctx, year: number): Promise<repo.ReverseChargeRow[]> {
  return repo.reverseChargeOfYear(ctx, year);
}

/**
 * Cancelled receipts whose § 13b tax was due in a quarter of `year` (R-KU-09): the
 * overview names them instead of dropping them silently – a quarter already declared may need a
 * correction. Base and tax as calculated when finalizing. Reading only.
 */
export async function listCancelledReverseChargeOfYear(
  ctx: Ctx,
  year: number,
): Promise<repo.ReverseChargeRow[]> {
  const { receipts } = schema;
  const rows = await ctx.db
    .select({
      id: receipts.id,
      period: receipts.rcPeriod,
      baseCents: receipts.rcBaseCents,
      taxCents: receipts.rcTaxCents,
      assumptions: receipts.rcAssumptions,
    })
    .from(receipts)
    .where(
      and(
        eq(receipts.workspaceId, ctx.workspaceId),
        eq(receipts.status, 'cancelled'),
        ne(receipts.reverseCharge, 'none'),
        isNotNull(receipts.rcPeriod),
        like(receipts.rcPeriod, `${String(year)}-Q%`),
      ),
    )
    .orderBy(asc(receipts.rcPeriod), asc(receipts.id));
  return rows.flatMap((row) =>
    row.period === null
      ? []
      : [
          {
            id: row.id,
            period: row.period,
            baseCents: row.baseCents ?? 0,
            taxCents: row.taxCents ?? 0,
            provisional: row.assumptions.includes('exchange_rate_estimated'),
          },
        ],
  );
}

/** Ids of finalized receipts (cancelled ones too) after `after`, at most `limit` – for the search index. */
export function listFinalizedReceiptIds(
  ctx: Ctx,
  after: string | null,
  limit: number,
): Promise<string[]> {
  return repo.finalizedIdPage(ctx, after, Math.min(Math.max(limit, 1), 500));
}
