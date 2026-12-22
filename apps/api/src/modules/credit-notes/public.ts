// What other modules may use from the corrections module – above all the bank matching of
// the allocation module, which allocates a refund to a correction (R-KOR-05, R-KOR-06). Corrections are
// rows of the invoices module; these functions hand over to it.
import type { Invoice } from '@billjack/contracts';
import type { Ctx } from '../../kernel/index.ts';
import * as invoices from '../invoices/public.ts';

/** The corrections of an invoice (drafts too), oldest first. */
export function listCorrectionsOf(ctx: Ctx, invoiceId: string): Promise<Invoice[]> {
  return invoices.listCorrectionsOf(ctx, invoiceId);
}

/** A correction (draft or finalized); `null` when unknown in this workspace or not a correction. */
export function getCorrection(ctx: Ctx, id: string): Promise<Invoice | null> {
  return invoices.findCorrection(ctx, id);
}

/**
 * A refund paid back to the customer: lowers what the correction owes back by `cents` (> 0).
 * More than is owed → `CORRECTION_REFUND_EXCEEDED`; a draft → `INVOICE_NOT_FINALIZED`. Raises
 * `correction.refund_changed`. What is owed back is `−openCents` of the correction.
 */
export function applyRefund(ctx: Ctx, correctionId: string, cents: number): Promise<Invoice> {
  return invoices.applyRefund(ctx, correctionId, cents);
}

/** Takes a refund back: raises what the correction owes back by `cents` (> 0), at most its total. */
export function revertRefund(ctx: Ctx, correctionId: string, cents: number): Promise<Invoice> {
  return invoices.revertRefund(ctx, correctionId, cents);
}
