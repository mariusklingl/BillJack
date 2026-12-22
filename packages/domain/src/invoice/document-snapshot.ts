// What a printed invoice shows (`DocumentSnapshot`): built when finalizing and – with the same
// function – by the live preview in the browser. No Node, no clock, no I/O: everything comes in.
import {
  PLACE_OF_SUPPLY_NOTICES,
  type DocumentIssuer,
  type DocumentKind,
  type DocumentRecipient,
  type DocumentSnapshot,
  type Invoice,
  type InvoiceDraftContent,
  type PlaceOfSupply,
  type TaxRegime,
} from '@billjack/contracts';
import { formatMoney } from '../money/money.ts';
import { resolvePlaceholders, type PlaceholderValues } from '../placeholders/placeholders.ts';
import { calculateInvoice, type InvoiceCalculation } from './calculate.ts';
import { dueDate, germanDate } from './dates.ts';

/** The content of a document as the editor keeps it; the contact itself is not printed. */
export type DocumentContent = Omit<InvoiceDraftContent, 'contactId'>;

export interface DocumentSnapshotInput {
  /** Default `invoice`. */
  readonly kind?: DocumentKind;
  /** `null` in a draft: the sheet is marked as a draft. */
  readonly number: string | null;
  readonly content: DocumentContent;
  /** The sender; in the preview the one of today (`GET /invoices/editor-context`). */
  readonly issuer: DocumentIssuer;
  /** The regime on the service date; `null`: a draft without a tax status (no notice). */
  readonly taxMode: TaxRegime | null;
  /** The whole greeting of the contact for `{{contact.greeting}}` (`contact-defaults`). */
  readonly greeting: string | null;
  /** Only on a correction. */
  readonly correction?: DocumentSnapshot['correction'];
}

const EMPTY_RECIPIENT: DocumentRecipient = {
  name: '',
  contactPerson: null,
  addressLines: [],
  country: null,
  vatId: null,
  number: null,
};

/** `01.06.2027 – 30.06.2027`, or one day, or `null` when nothing is set. */
export function servicePeriodText(content: {
  readonly serviceDate: string | null;
  readonly servicePeriodStart: string | null;
  readonly servicePeriodEnd: string | null;
}): string | null {
  if (content.serviceDate !== null) return germanDate(content.serviceDate);
  const { servicePeriodStart: start, servicePeriodEnd: end } = content;
  if (start !== null && end !== null) return `${germanDate(start)} – ${germanDate(end)}`;
  if (start !== null) return germanDate(start);
  if (end !== null) return germanDate(end);
  return null;
}

/**
 * What `{{document.number}}` shows in a draft. The number is assigned when the invoice is
 * finalized (R-NUM-01); until then a sentence like "unter Angabe der Rechnungsnummer …" would end
 * in nothing. A finalized document always has its number and never shows this text.
 */
export const DRAFT_NUMBER_TEXT = '(noch nicht vergeben)';

/** The values of every placeholder of an invoice (`PLACEHOLDER_KEYS`, SET-05). */
export function invoicePlaceholderValues(
  input: DocumentSnapshotInput,
  calculation: InvoiceCalculation,
): PlaceholderValues {
  const { content, issuer, correction } = input;
  const due = dueDate(content.invoiceDate, content.paymentTermDays);
  return {
    'company.name': issuer.name,
    'company.owner': issuer.owner,
    'contact.greeting': input.greeting,
    'contact.name': content.recipient?.name,
    'contact.person': content.recipient?.contactPerson,
    'contact.number': content.recipient?.number,
    'document.number': input.number ?? DRAFT_NUMBER_TEXT,
    'document.date': content.invoiceDate === null ? null : germanDate(content.invoiceDate),
    'document.subject': content.subject,
    'document.total': formatMoney(calculation.grossCents),
    'document.service_period': servicePeriodText(content),
    'invoice.due_date': due === null ? null : germanDate(due),
    'invoice.payment_term_days':
      content.paymentTermDays === null ? null : String(content.paymentTermDays),
    'correction.invoice_number': correction?.invoiceNumber,
    'correction.invoice_date': correction ? germanDate(correction.invoiceDate) : null,
  };
}

function serviceOf(
  content: Pick<DocumentContent, 'serviceDate' | 'servicePeriodStart' | 'servicePeriodEnd'>,
): DocumentSnapshot['service'] {
  if (content.serviceDate !== null) return { date: content.serviceDate };
  if (content.servicePeriodStart !== null && content.servicePeriodEnd !== null) {
    return { start: content.servicePeriodStart, end: content.servicePeriodEnd };
  }
  return null;
}

/** The sentences under the total, in the order of the sheet (R-KU-02, then R-KU-10). */
export function documentNotices(
  taxMode: TaxRegime | null,
  issuer: Pick<DocumentIssuer, 'smallBusinessNotice'>,
  placeOfSupply: PlaceOfSupply,
): string[] {
  const notices: string[] = [];
  if (taxMode === 'small_business' && issuer.smallBusinessNotice) {
    notices.push(issuer.smallBusinessNotice);
  }
  if (placeOfSupply !== 'DE') notices.push(PLACE_OF_SUPPLY_NOTICES[placeOfSupply]);
  return notices;
}

/**
 * The sheet of a **finalized** invoice, from what was stored with it: the frozen sender and
 * recipient, the resolved texts and the stored amounts – nothing is calculated again (R-RE-04).
 * `null` for a draft: its sheet comes from `buildDocumentSnapshot`.
 */
export function documentSnapshotOfInvoice(invoice: Invoice): DocumentSnapshot | null {
  if (invoice.finalizedAt === null || invoice.number === null || invoice.issuer === null) {
    return null;
  }
  const { taxStatus: _taxStatus, ...issuer } = invoice.issuer;
  const { correction } = invoice;
  return {
    kind: invoice.kind,
    number: invoice.number,
    correction: correction
      ? {
          kind: correction.kind,
          invoiceNumber: correction.invoiceNumber,
          invoiceDate: correction.invoiceDate,
          reason: correction.reason,
        }
      : null,
    issuer,
    recipient: invoice.recipient ?? EMPTY_RECIPIENT,
    invoiceDate: invoice.invoiceDate,
    service: serviceOf(invoice),
    dueDate: invoice.dueDate,
    paymentTermDays: invoice.paymentTermDays,
    reference: invoice.reference,
    subject: invoice.subject ?? '',
    headerText: invoice.headerTextResolved ?? '',
    footerText: invoice.footerTextResolved ?? '',
    items: invoice.items.map((item) => ({
      position: item.position,
      name: item.name,
      description: item.description,
      quantityMilli: item.quantityMilli,
      unit: item.unit,
      unitPriceCents: item.unitPriceCents,
      discount: item.discount,
      discountCents: item.discountCents,
      taxCode: item.taxCode,
      taxRateBp: item.taxRateBp,
      netCents: item.netCents,
      taxCents: item.taxCents,
      grossCents: item.grossCents,
    })),
    subtotalCents: invoice.subtotalCents,
    totalDiscount: invoice.totalDiscount,
    totalDiscountCents: invoice.totalDiscountCents,
    netCents: invoice.netCents,
    taxCents: invoice.taxCents,
    grossCents: invoice.grossCents,
    currency: 'EUR',
    taxMode: invoice.taxMode,
    placeOfSupply: invoice.placeOfSupply,
    notices: documentNotices(invoice.taxMode, issuer, invoice.placeOfSupply),
  };
}

/**
 * The document as it is printed: amounts calculated (R-GELD-02/03), placeholders in header and
 * footer resolved, and the notices under the total in this order – the small-business notice of
 * the sender (R-KU-02), then the notice for a service not taxable in Germany (R-KU-10).
 * Throws for `standard` taxation like `calculateInvoice`.
 */
export function buildDocumentSnapshot(input: DocumentSnapshotInput): DocumentSnapshot {
  const { content, issuer, taxMode } = input;
  const calculation = calculateInvoice(content.items, content.totalDiscount, taxMode);
  const values = invoicePlaceholderValues(input, calculation);
  const notices = documentNotices(taxMode, issuer, content.placeOfSupply);
  return {
    kind: input.kind ?? 'invoice',
    number: input.number,
    correction: input.correction ?? null,
    issuer,
    recipient: content.recipient ?? EMPTY_RECIPIENT,
    invoiceDate: content.invoiceDate,
    service: serviceOf(content),
    dueDate: dueDate(content.invoiceDate, content.paymentTermDays),
    paymentTermDays: content.paymentTermDays,
    reference: content.reference,
    subject: content.subject ?? '',
    headerText: resolvePlaceholders(content.headerText ?? '', values).text,
    footerText: resolvePlaceholders(content.footerText ?? '', values).text,
    items: content.items.map((item, index) => {
      const line = calculation.items[index];
      if (!line) throw new Error('Calculation does not match the items');
      return {
        position: index + 1,
        name: item.name,
        description: item.description,
        quantityMilli: item.quantityMilli,
        unit: item.unit,
        unitPriceCents: item.unitPriceCents,
        discount: item.discount,
        discountCents: line.discountCents,
        taxCode: line.taxCode,
        taxRateBp: line.taxRateBp,
        netCents: line.netCents,
        taxCents: line.taxCents,
        grossCents: line.grossCents,
      };
    }),
    subtotalCents: calculation.subtotalCents,
    totalDiscount: content.totalDiscount,
    totalDiscountCents: calculation.totalDiscountCents,
    netCents: calculation.netCents,
    taxCents: calculation.taxCents,
    grossCents: calculation.grossCents,
    currency: 'EUR',
    taxMode,
    placeOfSupply: content.placeOfSupply,
    notices,
  };
}
