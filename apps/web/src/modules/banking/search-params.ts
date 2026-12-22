// What the address of the list holds: the account, the status tab, the search text, the period and
// the sorting. Read leniently (anything unknown falls back), written only when it differs from
// the default.
import { idSchema, TRANSACTION_LIST_TABS, TRANSACTION_SORTS } from '@billjack/contracts';
import { isIsoDate } from '@billjack/domain';

export type ListSearch = {
  readonly account: string | null;
  readonly tab: (typeof TRANSACTION_LIST_TABS)[number];
  readonly q: string;
  readonly from: string | null;
  readonly to: string | null;
  readonly sort: (typeof TRANSACTION_SORTS)[number];
};

export const DEFAULT_SEARCH: ListSearch = {
  account: null,
  tab: 'all',
  q: '',
  from: null,
  to: null,
  sort: '-date',
};

const day = (value: unknown): string | null =>
  typeof value === 'string' && isIsoDate(value) ? value : null;

export function readListSearch(raw: Record<string, unknown>): ListSearch {
  const account = idSchema.safeParse(raw['account']);
  return {
    account: account.success ? account.data : null,
    tab: TRANSACTION_LIST_TABS.find((tab) => tab === raw['tab']) ?? 'all',
    q: typeof raw['q'] === 'string' ? raw['q'] : '',
    from: day(raw['from']),
    to: day(raw['to']),
    sort: TRANSACTION_SORTS.find((sort) => sort === raw['sort']) ?? '-date',
  };
}

export function writeListSearch(search: ListSearch): Record<string, unknown> {
  return {
    ...(search.account ? { account: search.account } : {}),
    ...(search.tab !== 'all' ? { tab: search.tab } : {}),
    ...(search.q !== '' ? { q: search.q } : {}),
    ...(search.from ? { from: search.from } : {}),
    ...(search.to ? { to: search.to } : {}),
    ...(search.sort !== '-date' ? { sort: search.sort } : {}),
  };
}

/** `?remap=1` from the account settings: map the columns of the next file anew. */
export function readRemap(raw: Record<string, unknown>): boolean {
  const value = raw['remap'];
  return value === 1 || value === '1' || value === true;
}

/** `?year=2027` on the import history: the year of the coverage timeline; `null` = this year. */
export function readCoverageYear(raw: Record<string, unknown>): number | null {
  const value = raw['year'];
  const year = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : null;
}
