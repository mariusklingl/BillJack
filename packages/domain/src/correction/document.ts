// What a printed correction shows (`DocumentSnapshot`, R-KOR-01): the sheet of an invoice with
// the amounts of `CorrectionCalculation`, the reference to the corrected invoice and the notices
// of the invoice (R-KU-02, R-KU-10 hold for the correction too). No clock, no I/O.
import type {
  DocumentIssuer,
  DocumentRecipient,
  DocumentSnapshot,
  PlaceOfSupply,
  TaxRegime,
} from '@billjack/contracts';
import { resolvePlaceholders } from '../placeholders/placeholders.ts';
import { documentNotices, invoicePlaceholderValues } from '../invoice/document-snapshot.ts';
import type { CorrectionCalculation } from './calculate.ts';

/** The texts of an item, taken from the invoice item at the same position. */
export interface CorrectionItemText {
  readonly position: number;
  readonly name: string;
  readonly description: string | null;
  readonly unit: string | null;
}

export interface CorrectionDocumentInput {
  /** `null` in a draft: the sheet is marked as a draft. */
  readonly number: string | null;
  readonly correction: NonNullable<DocumentSnapshot['correction']>;
  /** Copied from the invoice (R-KOR-01). */
  readonly recipient: DocumentRecipient;
  readonly placeOfSupply: PlaceOfSupply;
  readonly serviceDate: string | null;
  readonly servicePeriodStart: string | null;
  readonly servicePeriodEnd: string | null;
  readonly reference: string | null;
  /** Of the correction. */
  readonly invoiceDate: string | null;
  readonly subject: string | null;
  /** With `{{placeholders}}`. */
  readonly headerText: string | null;
  readonly footerText: string | null;
  readonly calculation: CorrectionCalculation;
  /** The texts of the invoice items. */
  readonly itemTexts: readonly CorrectionItemText[];
  readonly issuer: DocumentIssuer;
  /** The regime of the invoice. */
  readonly taxMode: TaxRegime | null;
  readonly greeting: string | null;
}

/** The correction as it is printed: placeholders resolved, amounts as calculated. */
export function buildCorrectionSnapshot(input: CorrectionDocumentInput): DocumentSnapshot {
  const { calculation, issuer, taxMode } = input;
  const texts = new Map(input.itemTexts.map((text) => [text.position, text]));
  const content = {
    recipient: input.recipient,
    placeOfSupply: input.placeOfSupply,
    invoiceDate: input.invoiceDate,
    serviceDate: input.serviceDate,
    servicePeriodStart: input.servicePeriodStart,
    servicePeriodEnd: input.servicePeriodEnd,
    paymentTermDays: null,
    reference: input.reference,
    subject: input.subject,
    headerText: input.headerText,
    footerText: input.footerText,
    items: [],
    totalDiscount: calculation.totalDiscount,
  };
  const values = invoicePlaceholderValues(
    {
      kind: 'correction',
      number: input.number,
      content,
      issuer,
      taxMode,
      greeting: input.greeting,
      correction: input.correction,
    },
    calculation,
  );
  const service: DocumentSnapshot['service'] =
    input.serviceDate !== null
      ? { date: input.serviceDate }
      : input.servicePeriodStart !== null && input.servicePeriodEnd !== null
        ? { start: input.servicePeriodStart, end: input.servicePeriodEnd }
        : null;
  return {
    kind: 'correction',
    number: input.number,
    correction: input.correction,
    issuer,
    recipient: input.recipient,
    invoiceDate: input.invoiceDate,
    service,
    dueDate: null,
    paymentTermDays: null,
    reference: input.reference,
    subject: input.subject ?? '',
    headerText: resolvePlaceholders(input.headerText ?? '', values).text,
    footerText: resolvePlaceholders(input.footerText ?? '', values).text,
    items: calculation.items.map((line) => {
      const text = texts.get(line.position);
      return {
        position: line.position,
        name: text?.name ?? '',
        description: text?.description ?? null,
        quantityMilli: line.quantityMilli,
        unit: text?.unit ?? null,
        unitPriceCents: line.unitPriceCents,
        discount: line.discount,
        discountCents: line.discountCents,
        taxCode: line.taxCode,
        taxRateBp: line.taxRateBp,
        netCents: line.netCents,
        taxCents: line.taxCents,
        grossCents: line.grossCents,
      };
    }),
    subtotalCents: calculation.subtotalCents,
    totalDiscount: calculation.totalDiscount,
    totalDiscountCents: calculation.totalDiscountCents,
    netCents: calculation.netCents,
    taxCents: calculation.taxCents,
    grossCents: calculation.grossCents,
    currency: 'EUR',
    taxMode,
    placeOfSupply: input.placeOfSupply,
    notices: documentNotices(taxMode, issuer, input.placeOfSupply),
  };
}
