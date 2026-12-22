// The editor keeps what a person types as text and small drafts (a quantity "1,5", a discount
// "7,5") and turns it into the content of the contract only when it is readable. Amounts are never
// calculated here: `@billjack/domain` does (R-GELD-02, R-GELD-03), the editor shows the result.
import type {
  Discount,
  DocumentRecipient,
  Invoice,
  InvoiceDraftContent,
  InvoiceDraftItem,
  PlaceOfSupply,
} from '@billjack/contracts';
import { invoiceText } from './invoices.messages.ts';

/** A discount as typed: a share as text, an amount in cents. */
export type DiscountDraft =
  | { readonly kind: 'percent'; readonly text: string }
  | { readonly kind: 'amount'; readonly cents: number | null }
  | null;

export type ItemDraft = {
  /** Stable for the life of the editor: React key and id of the row in the table. */
  readonly key: string;
  readonly productId: string | null;
  readonly name: string;
  readonly description: string;
  /** "1,5": comma, up to three decimals. */
  readonly quantity: string;
  readonly unit: string;
  readonly unitPriceCents: number | null;
  readonly discount: DiscountDraft;
};

export type ServiceKind = 'date' | 'period';

export type FormState = {
  readonly contactId: string | null;
  readonly recipient: DocumentRecipient | null;
  readonly placeOfSupply: PlaceOfSupply;
  readonly invoiceDate: string | null;
  readonly serviceKind: ServiceKind;
  readonly serviceDate: string | null;
  readonly servicePeriodStart: string | null;
  readonly servicePeriodEnd: string | null;
  /** Days as text; empty: none yet. */
  readonly paymentTerm: string;
  readonly reference: string;
  readonly subject: string;
  readonly headerText: string;
  readonly footerText: string;
  readonly items: readonly ItemDraft[];
  readonly totalDiscount: DiscountDraft;
  /**
   * R-PAY-01: print a GiroCode when finalizing. Left out (the template form of recurring
   * invoices): the content does not name it and the draft takes the setting of the workspace.
   */
  readonly paymentCode?: boolean;
};

/** Problems of single fields by the path of the contract (`items.1.quantityMilli`). */
export type FieldErrors = Readonly<Record<string, string>>;

let counter = 0;
export const newItemKey = (): string => {
  counter += 1;
  return `item-${String(counter)}`;
};

// ───────────────────────────── numbers as people write them ─────────────────────────────

/** "1,5" → 1500 (thousandths). Only a comma separates the decimals: "1.500" is refused. */
export function parseQuantity(text: string): number | null {
  const match = /^(\d{1,9})(?:,(\d{1,3}))?$/.exec(text.trim());
  if (!match) return null;
  const [, whole = '', fraction = ''] = match;
  return Number(whole) * 1000 + Number(fraction.padEnd(3, '0'));
}

/** 1500 → "1,5". */
export function quantityText(quantityMilli: number): string {
  const whole = Math.trunc(quantityMilli / 1000);
  const fraction = String(quantityMilli % 1000)
    .padStart(3, '0')
    .replace(/0+$/u, '');
  return fraction ? `${String(whole)},${fraction}` : String(whole);
}

/** "7,5" → 750 (basis points), from 0,01 to 100. */
export function parsePercent(text: string): number | null {
  const match = /^(\d{1,3})(?:,(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const [, whole = '', fraction = ''] = match;
  const basisPoints = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return basisPoints >= 1 && basisPoints <= 10_000 ? basisPoints : null;
}

/** 750 → "7,5". */
export function percentText(basisPoints: number): string {
  const whole = Math.trunc(basisPoints / 100);
  const fraction = String(basisPoints % 100)
    .padStart(2, '0')
    .replace(/0+$/u, '');
  return fraction ? `${String(whole)},${fraction}` : String(whole);
}

const MAX_CENTS = 99_999_999_99;

// ───────────────────────────── draft ⇄ form ─────────────────────────────

function discountDraftOf(discount: Discount | null): DiscountDraft {
  if (discount === null) return null;
  return discount.type === 'percent'
    ? { kind: 'percent', text: percentText(discount.basisPoints) }
    : { kind: 'amount', cents: discount.cents };
}

export function emptyItem(overrides: Partial<ItemDraft> = {}): ItemDraft {
  return {
    key: newItemKey(),
    productId: null,
    name: '',
    description: '',
    quantity: '1',
    unit: '',
    unitPriceCents: null,
    discount: null,
    ...overrides,
  };
}

export function formOfInvoice(invoice: Invoice): FormState {
  const period = invoice.servicePeriodStart !== null || invoice.servicePeriodEnd !== null;
  return {
    contactId: invoice.contactId,
    recipient: invoice.recipient,
    placeOfSupply: invoice.placeOfSupply,
    invoiceDate: invoice.invoiceDate,
    serviceKind: period && invoice.serviceDate === null ? 'period' : 'date',
    serviceDate: invoice.serviceDate,
    servicePeriodStart: invoice.servicePeriodStart,
    servicePeriodEnd: invoice.servicePeriodEnd,
    paymentTerm: invoice.paymentTermDays === null ? '' : String(invoice.paymentTermDays),
    reference: invoice.reference ?? '',
    subject: invoice.subject ?? '',
    headerText: invoice.headerText ?? '',
    footerText: invoice.footerText ?? '',
    items: invoice.items.map((item) => ({
      key: newItemKey(),
      productId: item.productId,
      name: item.name,
      description: item.description ?? '',
      quantity: quantityText(item.quantityMilli),
      unit: item.unit ?? '',
      unitPriceCents: item.unitPriceCents,
      discount: discountDraftOf(item.discount),
    })),
    totalDiscount: discountDraftOf(invoice.totalDiscount),
    paymentCode: invoice.paymentCode,
  };
}

const blankToNull = (value: string): string | null => (value.trim() === '' ? null : value);

/** `null` and an error when the draft is unreadable; the second answer is always usable for the preview. */
function discountOf(
  draft: DiscountDraft,
  path: string,
  errors: Record<string, string>,
): Discount | null {
  if (draft === null) return null;
  if (draft.kind === 'percent') {
    if (draft.text.trim() === '') return null;
    const basisPoints = parsePercent(draft.text);
    if (basisPoints === null) {
      errors[path] = invoiceText('discountPercentInvalid');
      return null;
    }
    return { type: 'percent', basisPoints };
  }
  if (draft.cents === null) return null;
  if (draft.cents < 1 || draft.cents > MAX_CENTS) {
    errors[path] = invoiceText('discountAmountInvalid');
    return null;
  }
  return { type: 'amount', cents: draft.cents };
}

/**
 * The content the contract wants, and the fields that cannot be read yet. With errors the
 * content is still good enough for the preview (the unreadable parts count as empty), but it is
 * not sent: a half-typed quantity never becomes a draft on the server.
 */
export function contentOf(form: FormState): {
  content: InvoiceDraftContent;
  errors: FieldErrors;
} {
  const errors: Record<string, string> = {};
  const items = form.items.map((item, index): InvoiceDraftItem => {
    const quantityMilli = parseQuantity(item.quantity);
    if (quantityMilli === null) {
      errors[`items.${String(index)}.quantityMilli`] = invoiceText('quantityInvalid');
    }
    return {
      productId: item.productId,
      name: item.name,
      description: blankToNull(item.description),
      quantityMilli: quantityMilli ?? 0,
      unit: blankToNull(item.unit),
      unitPriceCents: item.unitPriceCents ?? 0,
      discount: discountOf(item.discount, `items.${String(index)}.discount`, errors),
    };
  });
  const term = form.paymentTerm.trim();
  let paymentTermDays: number | null = null;
  if (term !== '') {
    if (/^\d{1,3}$/.test(term) && Number(term) <= 365) paymentTermDays = Number(term);
    else errors['paymentTermDays'] = invoiceText('termInvalid');
  }
  const period = form.serviceKind === 'period';
  const content: InvoiceDraftContent = {
    contactId: form.contactId,
    recipient: form.recipient,
    placeOfSupply: form.placeOfSupply,
    invoiceDate: form.invoiceDate,
    serviceDate: period ? null : form.serviceDate,
    servicePeriodStart: period ? form.servicePeriodStart : null,
    servicePeriodEnd: period ? form.servicePeriodEnd : null,
    paymentTermDays,
    reference: blankToNull(form.reference),
    subject: blankToNull(form.subject),
    headerText: blankToNull(form.headerText),
    footerText: blankToNull(form.footerText),
    items,
    totalDiscount: discountOf(form.totalDiscount, 'totalDiscount', errors),
    ...(form.paymentCode === undefined ? {} : { paymentCode: form.paymentCode }),
  };
  return { content, errors };
}
