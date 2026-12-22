// What the address of the list holds: tab, direction, search text, period, category, sorting.
// Read leniently (anything unknown falls back), written only with values that differ from the
// default.
import {
  RECEIPT_DIRECTIONS,
  RECEIPT_LIST_TABS,
  RECEIPT_SORTS,
  type ReceiptDirection,
  type ReceiptListTab,
} from '@billjack/contracts';

export type ReceiptSort = (typeof RECEIPT_SORTS)[number];

export type ListSearch = {
  readonly tab: ReceiptListTab;
  readonly direction: ReceiptDirection;
  readonly q: string;
  /** `YYYY-MM-DD` or empty. */
  readonly from: string;
  readonly to: string;
  /** Empty: all categories. */
  readonly categoryId: string;
  readonly sort: ReceiptSort;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[0-9a-f-]{36}$/i;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export function readListSearch(raw: Record<string, unknown>): ListSearch {
  const from = text(raw['from']);
  const to = text(raw['to']);
  const categoryId = text(raw['categoryId']);
  return {
    tab: RECEIPT_LIST_TABS.find((tab) => tab === raw['tab']) ?? 'all',
    direction: RECEIPT_DIRECTIONS.find((direction) => direction === raw['direction']) ?? 'expense',
    q: text(raw['q']),
    from: DAY.test(from) ? from : '',
    to: DAY.test(to) ? to : '',
    categoryId: ID.test(categoryId) ? categoryId : '',
    sort: RECEIPT_SORTS.find((sort) => sort === raw['sort']) ?? '-added',
  };
}

/** The search object for the address: defaults are left out so the plain list has a plain address. */
export function writeListSearch(search: ListSearch): Record<string, unknown> {
  return {
    ...(search.tab !== 'all' ? { tab: search.tab } : {}),
    ...(search.direction !== 'expense' ? { direction: search.direction } : {}),
    ...(search.q !== '' ? { q: search.q } : {}),
    ...(search.from !== '' ? { from: search.from } : {}),
    ...(search.to !== '' ? { to: search.to } : {}),
    ...(search.categoryId !== '' ? { categoryId: search.categoryId } : {}),
    ...(search.sort !== '-added' ? { sort: search.sort } : {}),
  };
}
