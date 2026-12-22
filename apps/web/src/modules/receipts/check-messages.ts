// The sentences for the findings of the check (the live ones in the form, the ones in the dialog)
// and the way from a finding to its field. A finding names its field by `path`.
import type { ReceiptCheckCode, ReceiptCheckFinding } from '@billjack/contracts';
import { receiptText } from './receipts.messages.ts';

type Key = Parameters<typeof receiptText>[0];

const SIMPLE: Partial<Record<ReceiptCheckCode, Key>> = {
  receipt_date_missing: 'checkReceiptDateMissing',
  counterparty_missing: 'checkCounterpartyMissing',
  items_missing: 'checkItemsMissing',
  service_period_invalid: 'checkServicePeriodInvalid',
  paid_on_missing: 'checkPaidOnMissing',
  paid_on_unexpected: 'checkPaidOnUnexpected',
  file_missing: 'checkFileMissing',
  reverse_charge_service_date_missing: 'checkReverseChargeDate',
  reverse_charge_base_missing: 'checkReverseChargeBase',
  reverse_charge_income: 'checkReverseChargeIncome',
  duplicate_file: 'checkDuplicateFile',
  duplicate_number: 'checkDuplicateNumber',
  receipt_date_in_future: 'checkDateFuture',
};

const BY_ITEM: Partial<Record<ReceiptCheckCode, Key>> = {
  item_category_missing: 'checkItemCategoryMissing',
  item_amount_missing: 'checkItemAmountMissing',
  item_category_direction: 'checkItemCategoryDirection',
  item_category_archived: 'checkItemCategoryArchived',
  item_detail_missing: 'checkItemDetailMissing',
  possible_asset: 'checkPossibleAsset',
  possible_low_value_asset: 'checkPossibleLowValueAsset',
};

const DETAIL_LABEL = {
  occasion: 'detailOccasion',
  participants: 'detailParticipants',
  place: 'detailPlace',
  recipient: 'detailRecipient',
  kilometers: 'detailKilometers',
  route: 'detailRoute',
  days: 'detailDays',
} as const;

/** The index of the item a path points to (`items.2.amountCents` → 2), if it does. */
export function itemIndexOf(path: string | null): number | null {
  const match = /^items\.(\d+)(?:\.|$)/.exec(path ?? '');
  return match?.[1] === undefined ? null : Number(match[1]);
}

export function findingText(finding: ReceiptCheckFinding): string {
  const simple = SIMPLE[finding.code];
  if (simple) return receiptText(simple);
  const itemKey = BY_ITEM[finding.code];
  if (itemKey) {
    const index = itemIndexOf(finding.path);
    const detailKey = finding.detail?.key;
    return receiptText(itemKey, {
      n: (index ?? 0) + 1,
      detail: detailKey ? receiptText(DETAIL_LABEL[detailKey]) : '',
    });
  }
  return receiptText('checkFallback');
}

/** The findings of one field (and of what lies below it: `items` holds `items.0.amountCents`). */
export function findingsAt(
  findings: readonly ReceiptCheckFinding[],
  path: string,
): ReceiptCheckFinding[] {
  return findings.filter((finding) => finding.path === path);
}

/** A hit on the duplicate, for the link to the other receipt. */
export function duplicateIdOf(finding: ReceiptCheckFinding): string | null {
  return finding.detail?.receiptId ?? null;
}

/** Paths of the contract that have no field of their own: the nearest one that has. */
const FIELD_ALIASES: Readonly<Record<string, string>> = {
  serviceDate: 'servicePeriodStart',
  servicePeriodStart: 'serviceDate',
  servicePeriodEnd: 'serviceDate',
  number: 'number',
};

/** Takes the focus to the field a finding belongs to. */
export function focusField(path: string | null): void {
  const candidates: string[] = [];
  const parts = (path ?? '').split('.');
  for (let length = parts.length; length > 0; length -= 1) {
    const prefix = parts.slice(0, length).join('.');
    candidates.push(prefix);
    const alias = FIELD_ALIASES[prefix];
    if (alias) candidates.push(alias);
  }
  for (const candidate of candidates) {
    const element = document.querySelector<HTMLElement>(`[data-field="${candidate}"]`);
    if (!element) continue;
    element.scrollIntoView({ block: 'center' });
    const target = element.matches('input, textarea, button, select, [tabindex]')
      ? element
      : element.querySelector<HTMLElement>('input, textarea, button, select, [tabindex]');
    target?.focus();
    return;
  }
}
