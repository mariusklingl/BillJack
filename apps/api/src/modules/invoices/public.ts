// What other modules may use from invoices: bank matching (3.1), sending (3.2), corrections
// (3.3) and recurring invoices (4.1). Payments change only the open amount and the status –
// never the content of a finalized invoice (R-RE-04, R-RE-07).
import {
  invoiceEvents,
  type FileRef,
  type FinalizeInvoiceRequest,
  type Invoice,
  type InvoiceDraftContent,
  type InvoiceListItem,
} from '@billjack/contracts';
import { correctedInvoiceStatus } from '@billjack/domain';
import { AppError, conflict, files, type Ctx } from '../../kernel/index.ts';
import { changeRefund } from './corrections.ts';
import { defaultDeps, type InvoicesDeps } from './deps.ts';
import { finalizeInvoice } from './finalize.ts';
import { openInvoices } from './list.ts';
import {
  existingInvoiceNumbers,
  hasIssuedNumbers,
  importLegacyInvoice,
  legacyNumberExists,
  legacySummary,
  type LegacyInvoiceInput,
  type LegacyInvoiceOutcome,
  type LegacySummary,
} from './legacy.ts';
import * as repo from './repo.ts';
import {
  createDraftFrom,
  defaultFooterFor,
  invoiceOf,
  notFinalizedError,
  refuseCorrection,
  requireInvoice,
  requireRow,
  type DraftSource,
  type RecurringOrigin,
} from './service.ts';

export type { DraftSource, RecurringOrigin };

/**
 * R-MAHN-01: the footer a new invoice to this contact starts with – the default footer, for a
 * customer who is no business with the notice of § 286 Abs. 3 BGB.
 */
export { defaultFooterFor };

// Taking over old invoices.
export {
  existingInvoiceNumbers,
  hasIssuedNumbers,
  importLegacyInvoice,
  legacyNumberExists,
  legacySummary,
};
export type { LegacyInvoiceInput, LegacyInvoiceOutcome, LegacySummary };

/** The invoice (drafts and corrections too); `null` if unknown in this workspace. */
export async function getInvoice(ctx: Ctx, id: string): Promise<Invoice | null> {
  const row = await repo.findRow(ctx, id);
  return row ? invoiceOf(ctx, row) : null;
}

export interface OpenInvoiceFilter {
  /** Default `invoice`. */
  readonly kind?: 'invoice' | 'correction';
  readonly contactId?: string;
}

/** Finalized invoices with an open amount (`open`, `partially_paid`), earliest due first. */
export function listOpenInvoices(
  ctx: Ctx,
  filter: OpenInvoiceFilter = {},
): Promise<InvoiceListItem[]> {
  return openInvoices(ctx, filter);
}

const amountInvalid = (): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
    issues: [{ path: 'cents', message: 'Expected a positive integer' }],
  });

async function changeOpenAmount(ctx: Ctx, invoiceId: string, delta: number): Promise<Invoice> {
  const row = await requireRow(ctx, invoiceId, { lock: true });
  // A correction owes a refund instead (`applyRefund` of the corrections).
  refuseCorrection(row);
  if (row.finalizedAt === null || row.number === null) throw notFinalizedError();
  const openCents = row.openCents + delta;
  // R-KOR-05: what corrections credited is neither open nor paid any more.
  const creditedCents = await repo.creditedOf(ctx, invoiceId);
  if (openCents < 0 || openCents > row.grossCents - creditedCents) {
    throw conflict(
      'INVOICE_OPEN_AMOUNT_EXCEEDED',
      'The open amount would leave the range of the invoice',
    );
  }
  const status = correctedInvoiceStatus({ grossCents: row.grossCents, creditedCents, openCents });
  await repo.setOpenAmount(ctx, invoiceId, openCents, status);
  const entity = { type: 'invoice', id: invoiceId };
  await ctx.emit(
    invoiceEvents.InvoiceOpenAmountChanged,
    { invoiceId, openCents, status },
    {
      entity,
      summary: `Offener Betrag der Rechnung ${row.number} geändert`,
      diff: { openCents: { from: row.openCents, to: openCents } },
    },
  );
  if (openCents === 0 && row.openCents !== 0) {
    await ctx.emit(
      invoiceEvents.InvoicePaid,
      { invoiceId, number: row.number, grossCents: row.grossCents },
      { entity, summary: `Rechnung ${row.number} bezahlt` },
    );
  }
  return requireInvoice(ctx, invoiceId);
}

/**
 * A payment (or a correction, a write-off) lowers the open amount by `cents` (> 0). Below 0 →
 * `INVOICE_OPEN_AMOUNT_EXCEEDED`; a draft → `INVOICE_NOT_FINALIZED`.
 */
export function applyPayment(ctx: Ctx, invoiceId: string, cents: number): Promise<Invoice> {
  if (!Number.isSafeInteger(cents) || cents <= 0) throw amountInvalid();
  return changeOpenAmount(ctx, invoiceId, -cents);
}

/** Takes a payment back: raises the open amount by `cents` (> 0), never above the total. */
export function revertPayment(ctx: Ctx, invoiceId: string, cents: number): Promise<Invoice> {
  if (!Number.isSafeInteger(cents) || cents <= 0) throw amountInvalid();
  return changeOpenAmount(ctx, invoiceId, cents);
}

/** R-RE-09: marks the first sending; later calls change nothing. */
export async function markSent(ctx: Ctx, invoiceId: string, at: Date): Promise<Invoice> {
  const row = await requireRow(ctx, invoiceId, { lock: true });
  if (row.finalizedAt === null) throw notFinalizedError();
  // CONTRACT-GAP(3.2): there is no `invoice.sent` event; the delivery module records the sending.
  if (row.firstSentAt === null) await repo.setFirstSentAt(ctx, invoiceId, at);
  return requireInvoice(ctx, invoiceId);
}

/** A new draft from content (recurring invoices, corrections): event `invoice.draft_created`. */
export function createDraft(
  ctx: Ctx,
  content: InvoiceDraftContent,
  source: DraftSource,
): Promise<Invoice> {
  return createDraftFrom(ctx, content, source);
}

/**
 * A new draft of a recurring template: like `createDraft`, and it records the
 * template and the scheduled date it bills. The database lets a template bill a date at most once
 * (R-ABO-05); a second draft for the same date fails with a unique violation.
 */
export function createRecurringDraft(
  ctx: Ctx,
  content: InvoiceDraftContent,
  origin: RecurringOrigin,
): Promise<Invoice> {
  return createDraftFrom(ctx, content, 'recurring', 'invoice', origin);
}

/** The stored PDF of a finalized invoice (R-RE-05) – for sending and downloads. */
export async function getInvoicePdf(
  ctx: Ctx,
  invoiceId: string,
): Promise<{ ref: FileRef; bytes: Uint8Array }> {
  const row = await requireRow(ctx, invoiceId);
  if (row.finalizedAt === null || row.pdfFileId === null) throw notFinalizedError();
  return files.read(ctx, row.pdfFileId);
}

/**
 * Finalizes an invoice draft (R-RE-03) as `POST /invoices/:id/finalize` does – for recurring
 * invoices (4.1) and for the tests of other modules. `deps` defaults to the real renderer.
 */
export function finalizeDraft(
  ctx: Ctx,
  id: string,
  request: FinalizeInvoiceRequest,
  deps: InvoicesDeps = defaultDeps,
): Promise<Invoice> {
  return finalizeInvoice(ctx, deps, id, request);
}

// ── corrections ──────────────────────────────────────────────────────────
// Corrections are rows of this module's table; the `credit-notes` module serves their routes.

export type { InvoicesDeps };

export {
  cancelInvoice,
  checkCorrectionDraft,
  correctionPdfResponse,
  correctionSource,
  createCorrectionDraft,
  discardCorrectionDraft,
  finalizeCorrection,
  findCorrection,
  listCorrections,
  updateCorrectionDraft,
} from './corrections.ts';

/** The corrections of an invoice (drafts too), oldest first; `[]` for an unknown invoice. */
export async function listCorrectionsOf(ctx: Ctx, invoiceId: string): Promise<Invoice[]> {
  const corrections: Invoice[] = [];
  for (const row of await repo.correctionsOf(ctx, invoiceId)) {
    corrections.push(await invoiceOf(ctx, row));
  }
  return corrections;
}

/**
 * R-KOR-05: a refund paid back to the customer (bank matching, 3.1) lowers what the correction
 * owes back by `cents` (> 0); never below 0 → `CORRECTION_REFUND_EXCEEDED`.
 */
export function applyRefund(ctx: Ctx, correctionId: string, cents: number): Promise<Invoice> {
  if (!Number.isSafeInteger(cents) || cents <= 0) throw amountInvalid();
  return changeRefund(ctx, correctionId, cents);
}

/** Takes a refund back: raises what the correction owes back by `cents` (> 0), at most its total. */
export function revertRefund(ctx: Ctx, correctionId: string, cents: number): Promise<Invoice> {
  if (!Number.isSafeInteger(cents) || cents <= 0) throw amountInvalid();
  return changeRefund(ctx, correctionId, -cents);
}

// ── overview ─────────────────────────────────────────────────────────────

export interface ReceivablesOverview {
  /** Finalized invoices with an open amount (open and partially paid). */
  readonly openCount: number;
  readonly openCents: number;
  /** The part of them past the due date. */
  readonly overdueCount: number;
  readonly overdueCents: number;
  readonly draftCount: number;
}

/** What is owed to the workspace and what is overdue (DSH-03) – the numbers of `GET /invoices/summary`. */
export async function receivablesOverview(ctx: Ctx): Promise<ReceivablesOverview> {
  const summary = await repo.summary(ctx, { kind: 'invoice', words: [] }, ctx.clock.today());
  return {
    openCount: summary.counts.open + summary.counts.partially_paid,
    openCents: summary.openCents,
    overdueCount: summary.counts.overdue,
    overdueCents: summary.overdueCents,
    draftCount: summary.counts.draft,
  };
}

// ── reports ──────────────────────────────────────────────────────────────

/** How many drafts (invoices and corrections) carry an invoice date between `from` and `to`. */
export function countDraftsDated(
  ctx: Ctx,
  period: { readonly from: string; readonly to: string },
): Promise<number> {
  return repo.countDraftsDated(ctx, period.from, period.to);
}

/** Ids of finalized invoices and corrections after `after`, at most `limit` – for the search index. */
export function listFinalizedInvoiceIds(
  ctx: Ctx,
  after: string | null,
  limit: number,
): Promise<string[]> {
  return repo.finalizedIdPage(ctx, after, Math.min(Math.max(limit, 1), 500));
}
