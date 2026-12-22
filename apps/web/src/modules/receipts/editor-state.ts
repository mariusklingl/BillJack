// The form state of the receipt editor and its way to and from the contract. What is typed stays
// as the person typed it (texts, percent); `contentOf` turns it into the content of a `PUT` and
// names the fields that cannot be saved yet. Nothing is calculated here: the sum and the private
// parts come from `@billjack/domain` where they are shown.
import {
  CATEGORY_DETAIL_KEYS,
  type Receipt,
  type ReceiptDirection,
  type ReceiptDraftContent,
  type ReceiptDraftItem,
  type ReceiptPaymentMethod,
  type ReceiptReverseCharge,
  type SelfMadeReceipt,
} from '@billjack/contracts';

export type DetailKey = (typeof CATEGORY_DETAIL_KEYS)[number];
export type ServiceKind = 'date' | 'period';

export type ItemDraft = {
  /** Stable key for the list of the form; not sent. */
  key: string;
  categoryId: string | null;
  amountCents: number | null;
  description: string;
  /** 0–100. */
  privateSharePct: number;
  details: Partial<Record<DetailKey, string>>;
  /** Printed on the receipt, information only (R-BEL-04): the rate in basis points … */
  taxRateBp: number;
  /** … and the amount; `null`: nothing printed. */
  taxCents: number | null;
};

export type FormState = {
  direction: ReceiptDirection;
  number: string;
  receiptDate: string | null;
  contactId: string | null;
  counterpartyName: string;
  serviceKind: ServiceKind;
  serviceDate: string | null;
  servicePeriodStart: string | null;
  servicePeriodEnd: string | null;
  dueDate: string | null;
  isRecurring: boolean;
  foreignAmountCents: number | null;
  foreignCurrency: string;
  reverseCharge: ReceiptReverseCharge;
  /** § 13b in foreign currency: the base in EUR at the BMF monthly rate (R-BEL-05). */
  reverseChargeBaseCents: number | null;
  paymentMethod: ReceiptPaymentMethod;
  paidOn: string | null;
  /** Kept as stored; an own receipt is made in its own sheet and shown as a card. */
  selfMade: SelfMadeReceipt | null;
  tagsText: string;
  notes: string;
  items: ItemDraft[];
};

/** Field problems by path (the paths of the check findings): the key of a text in the messages. */
export type FieldErrors = Readonly<Record<string, string>>;

export const MAX_ITEMS = 50;
export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 40;
export const MAX_DETAIL_LENGTH = 500;
/** Rates a receipt prints most often, in basis points. */
export const TAX_RATES_BP = [1900, 700, 0] as const;

let counter = 0;
/** A key that is unique in this session. */
export const newKey = (): string => {
  counter += 1;
  return `item-${String(counter)}`;
};

export function emptyItem(patch: Partial<ItemDraft> = {}): ItemDraft {
  return {
    key: newKey(),
    categoryId: null,
    amountCents: null,
    description: '',
    privateSharePct: 0,
    details: {},
    taxRateBp: 1900,
    taxCents: null,
    ...patch,
  };
}

const textOf = (value: string | null): string => value ?? '';

function itemOf(item: Receipt['items'][number]): ItemDraft {
  return {
    key: item.id,
    categoryId: item.categoryId,
    amountCents: item.amountCents,
    description: textOf(item.description),
    privateSharePct: item.privateSharePct,
    details: { ...item.details },
    taxRateBp: item.statedTax?.rateBp ?? 1900,
    taxCents: item.statedTax?.cents ?? null,
  };
}

export function formOfReceipt(receipt: Receipt): FormState {
  const period = receipt.servicePeriodStart !== null || receipt.servicePeriodEnd !== null;
  return {
    direction: receipt.direction,
    number: textOf(receipt.number),
    receiptDate: receipt.receiptDate,
    contactId: receipt.contactId,
    counterpartyName: textOf(receipt.counterpartyName),
    serviceKind: period ? 'period' : 'date',
    serviceDate: receipt.serviceDate,
    servicePeriodStart: receipt.servicePeriodStart,
    servicePeriodEnd: receipt.servicePeriodEnd,
    dueDate: receipt.dueDate,
    isRecurring: receipt.isRecurring,
    foreignAmountCents: receipt.original?.amountCents ?? null,
    foreignCurrency: receipt.original?.currency ?? '',
    reverseCharge: receipt.reverseCharge,
    reverseChargeBaseCents: receipt.reverseChargeBaseCents ?? null,
    paymentMethod: receipt.paymentMethod,
    paidOn: receipt.paidOn,
    selfMade: receipt.selfMade,
    tagsText: receipt.tags.join(', '),
    notes: textOf(receipt.notes),
    items: receipt.items.map(itemOf),
  };
}

const blankToNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

/** Tags from the text typed with commas: trimmed, empty ones dropped, no repeats. */
export function parseTags(text: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const part of text.split(',')) {
    const tag = part.trim();
    if (tag === '' || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
  }
  return tags;
}

function draftItemOf(item: ItemDraft): ReceiptDraftItem {
  const details: Partial<Record<DetailKey, string>> = {};
  for (const key of CATEGORY_DETAIL_KEYS) {
    const value = item.details[key]?.trim();
    if (value) details[key] = value;
  }
  return {
    categoryId: item.categoryId,
    amountCents: item.amountCents !== null && item.amountCents >= 1 ? item.amountCents : null,
    description: blankToNull(item.description),
    privateSharePct: item.privateSharePct,
    details,
    statedTax:
      item.taxCents === null || item.taxCents < 0
        ? null
        : { rateBp: item.taxRateBp, cents: item.taxCents },
  };
}

/** The currency as typed: three letters, upper case (`usd` → `USD`). */
export const normalizeCurrency = (text: string): string => text.trim().toUpperCase();

/**
 * The content of a `PUT` and the fields that cannot be saved yet (the server would answer 400).
 * `errors` is empty when the form can be saved; an empty draft is fine – missing parts are the
 * business of the check, not of saving.
 */
export function contentOf(form: FormState): { content: ReceiptDraftContent; errors: FieldErrors } {
  const errors: Record<string, string> = {};
  const period = form.serviceKind === 'period';
  const currency = normalizeCurrency(form.foreignCurrency);

  if (period) {
    const { servicePeriodStart: start, servicePeriodEnd: end } = form;
    // One end only is saved (the check blocks finalizing); only an end before the start is refused.
    if (start !== null && end !== null && start > end) {
      errors['servicePeriodEnd'] = 'periodEndBeforeStart';
    }
  }

  form.items.forEach((item, index) => {
    const at = `items.${String(index)}`;
    if (item.amountCents !== null && item.amountCents < 1) {
      errors[`${at}.amountCents`] = 'itemAmountInvalid';
    }
    if (item.taxCents !== null && item.amountCents !== null && item.taxCents > item.amountCents) {
      errors[`${at}.statedTax.cents`] = 'itemStatedTaxTooHigh';
    }
    for (const key of CATEGORY_DETAIL_KEYS) {
      if ((item.details[key]?.trim().length ?? 0) > MAX_DETAIL_LENGTH) {
        errors[`${at}.details.${key}`] = 'tooLong';
      }
    }
  });

  const tags = parseTags(form.tagsText);
  if (tags.length > MAX_TAGS || tags.some((tag) => tag.length > MAX_TAG_LENGTH)) {
    errors['tags'] = 'tagsInvalid';
  }

  let original: ReceiptDraftContent['original'] = null;
  if (currency !== '' || form.foreignAmountCents !== null) {
    if (currency === '' || !/^[A-Z]{3}$/.test(currency)) {
      errors['original.currency'] = 'foreignCurrencyInvalid';
    } else if (currency === 'EUR') {
      errors['original.currency'] = 'foreignCurrencyEuro';
    } else if (form.foreignAmountCents === null || form.foreignAmountCents < 1) {
      errors['original.amountCents'] = 'foreignAmountMissing';
    } else {
      original = { amountCents: form.foreignAmountCents, currency };
    }
  }

  const content: ReceiptDraftContent = {
    direction: form.direction,
    number: blankToNull(form.number),
    receiptDate: form.receiptDate,
    contactId: form.contactId,
    counterpartyName: blankToNull(form.counterpartyName),
    serviceDate: period ? null : form.serviceDate,
    servicePeriodStart: period ? form.servicePeriodStart : null,
    servicePeriodEnd: period ? form.servicePeriodEnd : null,
    dueDate: form.dueDate,
    isRecurring: form.isRecurring,
    original,
    reverseCharge: form.direction === 'income' ? 'none' : form.reverseCharge,
    reverseChargeBaseCents:
      form.direction !== 'income' && form.reverseCharge !== 'none' && original !== null
        ? form.reverseChargeBaseCents
        : null,
    paymentMethod: form.paymentMethod,
    paidOn: form.paymentMethod === 'bank' ? null : form.paidOn,
    selfMade: form.selfMade,
    tags,
    notes: blankToNull(form.notes),
    items: form.items.map(draftItemOf),
  };
  return { content, errors };
}

/** The day that decides the quarter of § 13b: the day of service, or the end of the period. */
export function reverseChargeDay(content: ReceiptDraftContent): string | null {
  return content.serviceDate ?? content.servicePeriodEnd;
}
