// The check before finalizing (`GET /invoices/:id/check`, and again inside finalizing): gathers
// what `checkInvoice` of `packages/domain` needs. Reads only.
import type { InvoiceCheck, InvoiceCheckFinding, InvoiceDraftContent } from '@billjack/contracts';
import {
  assessThreshold,
  calculateInvoice,
  checkInvoice,
  isFoundingYearIn,
  priorYearOverLimit,
  type InvoiceCalculation,
} from '@billjack/domain';
import type { Ctx } from '../../kernel/index.ts';
import { getBillingRecipient } from '../contacts/public.ts';
import { checkCompanyComplete, getTaxStatusAt, type TaxStatusAt } from '../settings/public.ts';
import * as repo from './repo.ts';
import { limitTurnover } from './turnover.ts';
import {
  contentOf,
  finalizedError,
  numberPreview,
  refuseCorrection,
  requireRow,
} from './service.ts';

/** R-KU-03: the day whose tax status counts – the service date, at a period its end. */
export function taxDateOf(content: InvoiceDraftContent, today: string): string {
  return (
    content.serviceDate ??
    content.servicePeriodEnd ??
    content.servicePeriodStart ??
    content.invoiceDate ??
    today
  );
}

export interface CheckResult extends InvoiceCheck {
  readonly content: InvoiceDraftContent;
  /** Calculated in the regime of the service date (small business while none is recorded). */
  readonly calculation: InvoiceCalculation;
  readonly taxStatus: TaxStatusAt | null;
  readonly taxDate: string;
}

/** Everything the check finds about a draft, with what finalizing reuses. */
export async function runCheck(
  ctx: Ctx,
  row: repo.InvoiceRow,
  items: readonly repo.InvoiceItemRow[],
): Promise<CheckResult> {
  const today = ctx.clock.today();
  const content = contentOf(row, items);
  const taxDate = taxDateOf(content, today);
  const taxStatus = await getTaxStatusAt(ctx, taxDate);
  const regime = taxStatus?.regime ?? null;
  // Standard taxation has no tax path yet: the check reports it, the amounts stay those of the draft.
  const calculation = calculateInvoice(
    content.items,
    content.totalDiscount,
    regime === 'standard' ? null : regime,
  );
  const { missing } = await checkCompanyComplete(ctx);

  // R-KU-04, R-KU-07: only while the small-business regime applies. The founding year is the
  // calendar year the marked entry starts in, decided by the same function as the overview.
  let threshold: CheckResult['threshold'] = null;
  let priorYear: { year: number; turnoverCents: number } | null = null;
  if (regime === 'small_business') {
    const year = Number((content.invoiceDate ?? today).slice(0, 4));
    const turnover = await limitTurnover(ctx, year);
    if (priorYearOverLimit(turnover.previousYearCents)) {
      priorYear = { year: year - 1, turnoverCents: turnover.previousYearCents };
    }
    if (content.placeOfSupply === 'DE') {
      threshold = {
        year,
        ...assessThreshold({
          receivedCents: turnover.receivedCents,
          openCents: turnover.openCents,
          thisInvoiceCents: calculation.grossCents,
          isFoundingYear: isFoundingYearIn(taxStatus, year),
        }),
      };
    }
  }

  const billingEmail = content.contactId
    ? (await getBillingRecipient(ctx, content.contactId)).email
    : null;
  const findings: InvoiceCheckFinding[] = checkInvoice({
    content,
    calculation,
    companyMissing: missing,
    taxMode: regime,
    lastInvoice: await repo.lastFinalized(ctx, row.kind),
    threshold,
    priorYearOverLimit: priorYear,
    billingEmail,
  });
  return {
    ready: findings.every((finding) => finding.severity !== 'blocker'),
    findings,
    numberPreview: await numberPreview(ctx, row.kind, content.invoiceDate),
    threshold,
    billingEmail,
    content,
    calculation,
    taxStatus,
    taxDate,
  };
}

/** `GET /invoices/:id/check` – a draft only. */
export async function checkDraft(ctx: Ctx, id: string): Promise<InvoiceCheck> {
  const row = await requireRow(ctx, id);
  refuseCorrection(row);
  if (row.finalizedAt !== null) throw finalizedError();
  const result = await runCheck(ctx, row, await repo.loadItems(ctx, id));
  return {
    ready: result.ready,
    findings: result.findings,
    numberPreview: result.numberPreview,
    threshold: result.threshold,
    billingEmail: result.billingEmail,
  };
}
