// Finalizing (R-RE-03): one transaction, all or nothing. Lock the invoice → check → sender
// snapshot and tax status of the service date → number → texts and document → PDF → store the
// file → write the invoice → event. Anything thrown rolls everything back, the number included
// (R-NUM-02).
import {
  invoiceEvents,
  type FinalizeInvoiceRequest,
  type Invoice,
  type InvoiceCheckFinding,
} from '@billjack/contracts';
import {
  buildDocumentSnapshot,
  documentPaymentCode,
  invoiceSearchText,
  invoiceStatus,
  retainUntil,
} from '@billjack/domain';
import { AppError, files, numbering, type Ctx } from '../../kernel/index.ts';
import { getBillingRecipient } from '../contacts/public.ts';
import { getIssuerSnapshot } from '../settings/public.ts';
import { runCheck } from './check.ts';
import type { InvoicesDeps } from './deps.ts';
import { pdfName, renderDocument } from './pdf.ts';
import * as repo from './repo.ts';
import {
  contentColumns,
  itemColumns,
  refuseCorrection,
  requireInvoice,
  requireRow,
  staleError,
} from './service.ts';

const incomplete = (findings: InvoiceCheckFinding[]): AppError =>
  new AppError(422, 'INVOICE_INCOMPLETE', 'The invoice is not complete', { findings });

const acknowledgementRequired = (findings: InvoiceCheckFinding[]): AppError =>
  new AppError(422, 'INVOICE_ACKNOWLEDGEMENT_REQUIRED', 'A confirmation is required', {
    findings,
  });

/** `confirm` findings the request did not acknowledge. */
function unacknowledged(
  findings: readonly InvoiceCheckFinding[],
  acknowledge: FinalizeInvoiceRequest['acknowledge'],
): InvoiceCheckFinding[] {
  return findings.filter((finding) => {
    if (finding.severity !== 'confirm') return false;
    if (finding.code === 'threshold_exceeded') return !acknowledge.thresholdExceeded;
    if (finding.code === 'date_before_last_invoice')
      return acknowledge.dateBeforeLastReason === null;
    if (finding.code === 'prior_year_over_limit') return acknowledge.priorYearOverLimit !== true;
    return true;
  });
}

/** `POST /invoices/:id/finalize` */
export async function finalizeInvoice(
  ctx: Ctx,
  deps: InvoicesDeps,
  id: string,
  request: FinalizeInvoiceRequest,
): Promise<Invoice> {
  const row = await requireRow(ctx, id, { lock: true });
  refuseCorrection(row);
  // Finalized already (a repeated request): the invoice as it is, no second number.
  if (row.finalizedAt !== null) return requireInvoice(ctx, id);
  if (row.revision !== request.revision) throw staleError();

  const items = await repo.loadItems(ctx, id);
  const check = await runCheck(ctx, row, items);
  const blockers = check.findings.filter((finding) => finding.severity === 'blocker');
  if (blockers.length > 0) throw incomplete(blockers);
  const open = unacknowledged(check.findings, request.acknowledge);
  if (open.length > 0) throw acknowledgementRequired(open);

  const { content, calculation } = check;
  const { taxStatus: issuerTaxStatus, ...issuer } = await getIssuerSnapshot(ctx, check.taxDate);
  const taxMode = issuerTaxStatus.regime;
  // The check made sure there is a contact; the greeting comes from it.
  const greeting = content.contactId
    ? (await getBillingRecipient(ctx, content.contactId)).greeting
    : null;

  // An invoice taken over from another program may carry this number already: step over it.
  // R-NUM-03: the date variables of the number are those of the invoice date.
  const { formatted: number } = await numbering.next(ctx, row.kind, {
    isTaken: (candidate) => repo.numberInUse(ctx, row.kind, candidate),
    ...(content.invoiceDate === null ? {} : { date: content.invoiceDate }),
  });
  const document = buildDocumentSnapshot({
    kind: row.kind,
    number,
    content,
    issuer,
    taxMode,
    greeting,
  });
  // R-PAY-01: the GiroCode from the same snapshot the PDF prints – amount, IBAN, number. A code
  // that cannot be built (no valid IBAN, total not above 0, too long) means no code, never an
  // error: it is a convenience, not part of the invoice. Nothing here can fail after the number
  // was drawn; a failing renderer rolls everything back as before (R-NUM-02).
  const paymentCode = documentPaymentCode(document, { enabled: row.paymentCode });
  const bytes = await renderDocument(ctx, deps, document, paymentCode);
  const pdf = await files.store(ctx, {
    bytes,
    originalName: pdfName(number),
    allowedMimeTypes: ['application/pdf'],
  });

  // Items first: once `finalized_at` is set, the trigger locks them (R-RE-04).
  await repo.replaceItems(ctx, id, itemColumns(content, calculation));
  const now = ctx.clock.now();
  const today = ctx.clock.today();
  await repo.updateInvoice(ctx, id, {
    ...contentColumns(content, calculation, number),
    status: invoiceStatus({
      grossCents: calculation.grossCents,
      openCents: calculation.grossCents,
      cancelled: false,
    }),
    number,
    finalizedAt: now,
    issuer: { ...issuer, taxStatus: issuerTaxStatus },
    recipient: document.recipient,
    taxMode,
    headerTextResolved: document.headerText,
    footerTextResolved: document.footerText,
    openCents: calculation.grossCents,
    pdfFileId: pdf.id,
    pdfSha256: pdf.sha256,
    retainUntil: retainUntil(today),
    searchText: invoiceSearchText({
      number,
      recipientName: document.recipient.name,
      contactPerson: document.recipient.contactPerson,
      subject: content.subject,
    }),
  });

  const { thresholdExceeded, dateBeforeLastReason, priorYearOverLimit } = request.acknowledge;
  const acknowledged = new Set(
    check.findings.filter((finding) => finding.severity === 'confirm').map((f) => f.code),
  );
  const diff: Record<string, { from: unknown; to: unknown }> = {};
  if (acknowledged.has('threshold_exceeded') && thresholdExceeded) {
    diff['acknowledgedThresholdExceeded'] = { from: null, to: true };
  }
  if (acknowledged.has('prior_year_over_limit') && priorYearOverLimit === true) {
    diff['acknowledgedPriorYearOverLimit'] = { from: null, to: true };
  }
  if (acknowledged.has('date_before_last_invoice') && dateBeforeLastReason !== null) {
    diff['dateBeforeLastReason'] = { from: null, to: dateBeforeLastReason };
  }
  const label = row.kind === 'invoice' ? 'Rechnung' : 'Rechnungskorrektur';
  await ctx.emit(
    invoiceEvents.InvoiceFinalized,
    {
      invoiceId: id,
      kind: row.kind,
      number,
      contactId: content.contactId,
      invoiceDate: content.invoiceDate ?? today,
      dueDate: document.dueDate,
      grossCents: calculation.grossCents,
      taxableDomestic: content.placeOfSupply === 'DE',
      pdfFileId: pdf.id,
    },
    {
      entity: { type: 'invoice', id },
      summary: `${label} ${number} festgeschrieben`,
      ...(Object.keys(diff).length > 0 ? { diff } : {}),
    },
  );
  return requireInvoice(ctx, id);
}
