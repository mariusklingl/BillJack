// The check before finalizing (R-RE-02, R-RE-08, R-KU-02, R-KU-04, R-KU-07, R-KU-08, R-KU-10).
// Pure: everything it needs is passed in. `blocker` refuses finalizing, `confirm` needs an
// acknowledgement, `info` is only shown.
import {
  PLACEHOLDER_KEYS,
  type CompanyRequirement,
  type InvoiceCheckCode,
  type InvoiceCheckFinding,
  type InvoiceDraftContent,
  type TaxRegime,
} from '@billjack/contracts';
import { findPlaceholders } from '../placeholders/placeholders.ts';
import type { InvoiceCalculation } from './calculate.ts';
import { isEuAbroad } from './place-of-supply.ts';
import { findTaxStatements } from './tax-statements.ts';
import type { ThresholdAssessment } from './threshold.ts';

/** Placeholders an invoice may use; the `correction.*` keys belong to corrections only. */
export const INVOICE_PLACEHOLDER_KEYS: readonly string[] = PLACEHOLDER_KEYS.filter(
  (key) => !key.startsWith('correction.'),
);

export interface InvoiceCheckInput {
  readonly content: InvoiceDraftContent;
  /** `calculateInvoice` of the content. */
  readonly calculation: InvoiceCalculation;
  /** What the company profile lacks (`checkCompanyComplete`). */
  readonly companyMissing: readonly CompanyRequirement[];
  /** The regime on the service date – at the end of a period (R-KU-03); `null`: none recorded. */
  readonly taxMode: TaxRegime | null;
  /** The last finalized invoice of the same kind (R-RE-08); `null`: none yet. */
  readonly lastInvoice: { readonly date: string; readonly number: string } | null;
  /** R-KU-07; `null` when the invoice does not count towards the turnover. */
  readonly threshold: ThresholdAssessment | null;
  /**
   * R-KU-04: the year before, when its total turnover lay above 25.000 € while the regime is
   * still small business; `null` or left out otherwise.
   */
  readonly priorYearOverLimit?: { readonly year: number; readonly turnoverCents: number } | null;
  /** The billing e-mail of the contact; `null`: it has none. */
  readonly billingEmail: string | null;
  /** Placeholders the document may contain; default `INVOICE_PLACEHOLDER_KEYS`. */
  readonly placeholderKeys?: readonly string[];
}

const BLOCKER = 'blocker';
const blank = (value: string | null | undefined): boolean =>
  value === null || value === undefined || value.trim() === '';

type Detail = NonNullable<InvoiceCheckFinding['detail']>;

/** Every finding about the draft, in the order of the dialog (SCR-22). */
export function checkInvoice(input: InvoiceCheckInput): InvoiceCheckFinding[] {
  const { content, calculation } = input;
  const findings: InvoiceCheckFinding[] = [];
  const add = (
    code: InvoiceCheckCode,
    severity: InvoiceCheckFinding['severity'],
    path: string | null,
    detail?: Detail,
  ) => {
    findings.push({ code, severity, path, ...(detail === undefined ? {} : { detail }) });
  };

  // Sender (R-RE-02, R-KU-12): the tax status counts on the service date.
  const missing = [...input.companyMissing];
  if (input.taxMode === null && !missing.includes('tax_status')) missing.push('tax_status');
  if (missing.length > 0) add('company_incomplete', BLOCKER, null, { missing });
  if (input.taxMode === 'standard') add('tax_regime_not_supported', BLOCKER, null);

  // Recipient and place of supply (R-RE-02, R-KU-10).
  const recipient = content.recipient;
  if (content.contactId === null) add('contact_missing', BLOCKER, 'contactId');
  if (recipient === null || blank(recipient.name)) {
    add('recipient_name_missing', BLOCKER, 'recipient.name');
  }
  if (recipient === null || recipient.addressLines.every((line) => blank(line))) {
    add('recipient_address_missing', BLOCKER, 'recipient.addressLines');
  }
  const country = recipient?.country ?? null;
  if (content.placeOfSupply !== 'DE') {
    if (country === null) add('recipient_country_missing', BLOCKER, 'recipient.country');
    else {
      const abroadInEu = isEuAbroad(country);
      const fits =
        content.placeOfSupply === 'EU_B2B' ? abroadInEu : country !== 'DE' && !abroadInEu;
      if (!fits) add('place_of_supply_mismatch', BLOCKER, 'placeOfSupply');
    }
  }
  if (content.placeOfSupply === 'EU_B2B' && blank(recipient?.vatId)) {
    add('recipient_vat_id_missing', BLOCKER, 'recipient.vatId');
  }

  // Dates and terms.
  if (content.invoiceDate === null) add('invoice_date_missing', BLOCKER, 'invoiceDate');
  const { serviceDate, servicePeriodStart: start, servicePeriodEnd: end } = content;
  if (serviceDate === null && start === null && end === null) {
    add('service_date_missing', BLOCKER, 'serviceDate');
  } else if (serviceDate !== null && (start !== null || end !== null)) {
    add('service_period_invalid', BLOCKER, 'servicePeriodStart');
  } else if (serviceDate === null && (start === null || end === null)) {
    add(
      'service_period_invalid',
      BLOCKER,
      start === null ? 'servicePeriodStart' : 'servicePeriodEnd',
    );
  } else if (start !== null && end !== null && end < start) {
    add('service_period_invalid', BLOCKER, 'servicePeriodEnd');
  }
  if (content.paymentTermDays === null) add('payment_term_missing', BLOCKER, 'paymentTermDays');
  if (blank(content.subject)) add('subject_missing', BLOCKER, 'subject');

  // Items and amounts (R-RE-02).
  if (content.items.length === 0) add('items_missing', BLOCKER, 'items');
  content.items.forEach((item, index) => {
    if (blank(item.name)) add('item_name_missing', BLOCKER, `items.${String(index)}.name`);
    if (item.quantityMilli <= 0) {
      add('item_quantity_invalid', BLOCKER, `items.${String(index)}.quantityMilli`);
    }
    const line = calculation.items[index];
    if (line && item.discount !== null && exceeds(line.discountCents, line.amountCents)) {
      add('discount_too_large', BLOCKER, `items.${String(index)}.discount`);
    }
  });
  if (
    content.totalDiscount !== null &&
    exceeds(calculation.totalDiscountCents, calculation.subtotalCents)
  ) {
    add('discount_too_large', BLOCKER, 'totalDiscount');
  }
  if (calculation.grossCents < 0) add('total_negative', BLOCKER, null);

  // Texts: no tax statement (R-KU-08), no unknown placeholder.
  if (input.taxMode !== 'standard') {
    for (const [path, text] of textFields(content)) {
      const [first] = findTaxStatements(text);
      if (first) add('tax_statement_in_text', BLOCKER, path, { excerpt: first.excerpt });
    }
  }
  const allowed = new Set(input.placeholderKeys ?? INVOICE_PLACEHOLDER_KEYS);
  for (const path of ['headerText', 'footerText'] as const) {
    for (const found of findPlaceholders(content[path] ?? '')) {
      if (!allowed.has(found.key)) {
        add('unknown_placeholder', BLOCKER, path, { excerpt: `{{${found.key}}}` });
      }
    }
  }

  // Needs an acknowledgement (R-RE-08, R-KU-07).
  if (
    input.lastInvoice !== null &&
    content.invoiceDate !== null &&
    content.invoiceDate < input.lastInvoice.date
  ) {
    add('date_before_last_invoice', 'confirm', 'invoiceDate', {
      lastInvoiceDate: input.lastInvoice.date,
      lastInvoiceNumber: input.lastInvoice.number,
    });
  }
  if (input.priorYearOverLimit && input.taxMode === 'small_business') {
    add('prior_year_over_limit', 'confirm', null, {
      year: input.priorYearOverLimit.year,
      turnoverCents: input.priorYearOverLimit.turnoverCents,
    });
  }
  if (input.threshold?.level === 'exceeded') {
    add('threshold_exceeded', 'confirm', null, { level: 'exceeded' });
  } else if (input.threshold && input.threshold.level !== 'ok') {
    add('threshold_near', 'info', null, { level: input.threshold.level });
  }
  if (input.billingEmail === null) add('billing_email_missing', 'info', null);
  return findings;
}

/** A discount takes off more than the amount it applies to (or anything from nothing). */
function exceeds(discountCents: number, amountCents: number): boolean {
  if (amountCents <= 0) return discountCents > 0;
  return discountCents > amountCents;
}

/** The free texts R-KU-08 reads, with the path of their field. */
function textFields(content: InvoiceDraftContent): [string, string][] {
  const fields: [string, string | null][] = [
    ['subject', content.subject],
    ['headerText', content.headerText],
    ['footerText', content.footerText],
  ];
  content.items.forEach((item, index) => {
    fields.push([`items.${String(index)}.name`, item.name]);
    fields.push([`items.${String(index)}.description`, item.description]);
  });
  return fields.filter((field): field is [string, string] => field[1] !== null);
}
