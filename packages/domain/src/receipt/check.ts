// The check before finalizing a receipt (R-BEL-01, R-BEL-06, R-BEL-08, R-BEL-09, R-EUR-10,
// R-KU-09, R-GOBD-09). Pure: everything it needs is passed in. `blocker` refuses finalizing,
// `info` is only shown. Every code of `RECEIPT_CHECK_CODES` is raised in exactly one place.
import type {
  Category,
  ReceiptCheckCode,
  ReceiptCheckFinding,
  ReceiptDraftContent,
  ReceiptDuplicate,
} from '@billjack/contracts';
import { divideRoundHalfUp } from '../money/money.ts';

/** What the check needs to know about the category of an item. */
export interface ReceiptCheckCategory {
  readonly direction: Category['direction'];
  readonly group: Category['group'];
  readonly archived: boolean;
  readonly requiredDetails: Category['requiredDetails'];
}

export interface ReceiptCheckInput {
  readonly content: ReceiptDraftContent;
  /** The categories of the items by ID; an ID that is missing here counts as "no category". */
  readonly categories: ReadonlyMap<string, ReceiptCheckCategory>;
  /** The receipt has a file. */
  readonly hasFile: boolean;
  /** Today in the workspace. */
  readonly today: string;
  /** Other receipts that look like this one. */
  readonly duplicates: readonly ReceiptDuplicate[];
}

/** R-BEL-08: up to this amount without VAT a purchase is a work tool, booked at once (250,00 €). */
export const ASSET_LIMIT_CENTS = 25_000;
/** R-BEL-08: up to this amount without VAT a low-value asset, above it a fixed asset (800,00 €). */
export const LOW_VALUE_ASSET_LIMIT_CENTS = 80_000;
/** The VAT a receipt without stated tax is assumed to contain (19 %). */
const ASSUMED_VAT_BP = 1900n;
const ASSET_GROUPS: readonly Category['group'][] = ['it', 'office', 'assets'];

/**
 * R-BEL-08: the amount of an item without VAT – the limits apply to it even without input tax
 * deduction. With the tax stated on the receipt: the amount minus that tax; without: the amount
 * divided by 1,19 (rounded commercially), the usual estimate.
 */
export function netForAssetLimits(amountCents: number, statedTaxCents: number | null): number {
  if (statedTaxCents !== null) return amountCents - statedTaxCents;
  return Number(divideRoundHalfUp(BigInt(amountCents) * 10_000n, 10_000n + ASSUMED_VAT_BP));
}

const blank = (value: string | null | undefined): boolean =>
  value === null || value === undefined || value.trim() === '';

type Detail = NonNullable<ReceiptCheckFinding['detail']>;

/** Every finding about the draft, in the order of the form. */
export function checkReceipt(input: ReceiptCheckInput): ReceiptCheckFinding[] {
  const { content, categories } = input;
  const findings: ReceiptCheckFinding[] = [];
  const add = (
    code: ReceiptCheckCode,
    severity: ReceiptCheckFinding['severity'],
    path: string | null,
    detail?: Detail,
  ) => {
    findings.push({ code, severity, path, ...(detail === undefined ? {} : { detail }) });
  };

  // Header
  if (content.receiptDate === null) add('receipt_date_missing', 'blocker', 'receiptDate');
  else if (content.receiptDate > input.today) add('receipt_date_in_future', 'info', 'receiptDate');
  if (blank(content.counterpartyName)) add('counterparty_missing', 'blocker', 'counterpartyName');

  // Items (R-BEL-01, R-BEL-08, R-EUR-10)
  if (content.items.length === 0) add('items_missing', 'blocker', 'items');
  content.items.forEach((item, index) => {
    const at = `items.${String(index)}`;
    const category = item.categoryId === null ? undefined : categories.get(item.categoryId);
    if (category === undefined) add('item_category_missing', 'blocker', `${at}.categoryId`);
    if (item.amountCents === null) add('item_amount_missing', 'blocker', `${at}.amountCents`);
    if (category === undefined) return;

    const fits =
      category.direction === 'neutral' ||
      category.direction === (content.direction === 'expense' ? 'expense' : 'income');
    if (!fits) add('item_category_direction', 'blocker', `${at}.categoryId`);
    if (category.archived) add('item_category_archived', 'blocker', `${at}.categoryId`);
    for (const key of category.requiredDetails) {
      if (blank(item.details[key]))
        add('item_detail_missing', 'blocker', `${at}.details.${key}`, { key });
    }
    // R-BEL-08: the limits apply to the amount without VAT; a hint that leads to the right entry.
    if (ASSET_GROUPS.includes(category.group) && item.amountCents !== null) {
      const net = netForAssetLimits(item.amountCents, item.statedTax?.cents ?? null);
      if (net > LOW_VALUE_ASSET_LIMIT_CENTS) add('possible_asset', 'info', `${at}.amountCents`);
      else if (net > ASSET_LIMIT_CENTS) {
        add('possible_low_value_asset', 'info', `${at}.amountCents`);
      }
    }
  });

  // Service date or period, never both (R-BEL-09)
  const { serviceDate, servicePeriodStart: start, servicePeriodEnd: end } = content;
  if (serviceDate !== null && (start !== null || end !== null)) {
    add('service_period_invalid', 'blocker', 'serviceDate');
  } else if ((start === null) !== (end === null)) {
    add(
      'service_period_invalid',
      'blocker',
      start === null ? 'servicePeriodStart' : 'servicePeriodEnd',
    );
  } else if (start !== null && end !== null && start > end) {
    add('service_period_invalid', 'blocker', 'servicePeriodEnd');
  }

  // Payment (R-BEL-06): cash and private need the day, the bank line carries it itself.
  if (content.paymentMethod === 'bank') {
    if (content.paidOn !== null) add('paid_on_unexpected', 'blocker', 'paidOn');
  } else if (content.paidOn === null) {
    add('paid_on_missing', 'blocker', 'paidOn');
  }

  // The document itself (R-GOBD-09)
  if (!input.hasFile && content.selfMade === null) add('file_missing', 'blocker', 'file');

  // § 13b (R-KU-09): an expense only. Service day and invoice date decide the quarter; without
  // the service day the invoice date stands in, marked as an assumption (the receipt date itself
  // is required above). In foreign currency the base converted with the BMF monthly rate decides
  // (R-BEL-05); without it the result is provisional.
  if (content.reverseCharge !== 'none') {
    if (content.direction === 'income') add('reverse_charge_income', 'blocker', 'reverseCharge');
    if (serviceDate === null && end === null) {
      add('reverse_charge_service_date_missing', 'info', 'serviceDate');
    }
    if (content.original !== null && (content.reverseChargeBaseCents ?? null) === null) {
      add('reverse_charge_base_missing', 'info', 'reverseChargeBaseCents');
    }
  }

  // Duplicates are a warning, never a refusal (RCP-11).
  for (const duplicate of input.duplicates) {
    add(
      duplicate.reason === 'same_file' ? 'duplicate_file' : 'duplicate_number',
      'info',
      duplicate.reason === 'same_file' ? 'file' : 'number',
      { receiptId: duplicate.receiptId },
    );
  }
  return findings;
}
