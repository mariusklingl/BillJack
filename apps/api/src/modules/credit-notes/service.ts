// Corrections of invoices. The rows belong to the invoices module, which
// writes them under the lock of the corrected invoice; this module serves the routes and the
// surface for the bank matching (3.1). Every function runs in the transaction of the request.
import type {
  CancelInvoiceRequest,
  CorrectionCheck,
  CorrectionDraftContent,
  CorrectionListItem,
  CorrectionListQuery,
  CorrectionSource,
  Invoice,
} from '@billjack/contracts';
import { notFound, type Ctx } from '../../kernel/index.ts';
import * as invoices from '../invoices/public.ts';
import type { CreditNotesDeps } from './deps.ts';

export function listCorrections(
  ctx: Ctx,
  query: CorrectionListQuery,
): Promise<{ items: CorrectionListItem[]; nextCursor?: string }> {
  return invoices.listCorrections(ctx, query);
}

export function correctionSource(ctx: Ctx, invoiceId: string): Promise<CorrectionSource> {
  return invoices.correctionSource(ctx, invoiceId);
}

export function cancelInvoice(
  ctx: Ctx,
  deps: CreditNotesDeps,
  request: CancelInvoiceRequest,
): Promise<Invoice> {
  return invoices.cancelInvoice(ctx, deps, request);
}

export function createDraft(ctx: Ctx, invoiceId: string): Promise<Invoice> {
  return invoices.createCorrectionDraft(ctx, invoiceId);
}

/** A correction of this workspace; 404 for anything else, invoices included. */
export async function requireCorrection(ctx: Ctx, id: string): Promise<Invoice> {
  const correction = await invoices.findCorrection(ctx, id);
  if (!correction) throw notFound('Correction');
  return correction;
}

export function updateDraft(
  ctx: Ctx,
  id: string,
  revision: number,
  content: CorrectionDraftContent,
): Promise<Invoice> {
  return invoices.updateCorrectionDraft(ctx, id, revision, content);
}

export function discardDraft(ctx: Ctx, id: string): Promise<void> {
  return invoices.discardCorrectionDraft(ctx, id);
}

export function checkDraft(ctx: Ctx, id: string): Promise<CorrectionCheck> {
  return invoices.checkCorrectionDraft(ctx, id);
}

export function finalizeDraft(
  ctx: Ctx,
  deps: CreditNotesDeps,
  id: string,
  revision: number,
): Promise<Invoice> {
  return invoices.finalizeCorrection(ctx, deps, id, revision);
}

export function pdfResponse(
  ctx: Ctx,
  deps: CreditNotesDeps,
  id: string,
  download: boolean,
): Promise<Response> {
  return invoices.correctionPdfResponse(ctx, deps, id, download);
}
