// What the address of the workbench holds: the status tab, the account, the search text and the
// current bank line. Read leniently (anything unknown falls back), written only when it differs
// from the default.
import { idSchema } from '@billjack/contracts';
import { isIsoDate } from '@billjack/domain';

export const QUEUE_TABS = ['open', 'allocated', 'ignored', 'all'] as const;

export type QueueSearch = {
  readonly tab: (typeof QUEUE_TABS)[number];
  readonly account: string | null;
  readonly q: string;
  /** The bank line shown on the right; `null` = the first one of the queue. */
  readonly tx: string | null;
};

export const DEFAULT_QUEUE_SEARCH: QueueSearch = { tab: 'open', account: null, q: '', tx: null };

export function readQueueSearch(raw: Record<string, unknown>): QueueSearch {
  const account = idSchema.safeParse(raw['account']);
  const tx = idSchema.safeParse(raw['tx']);
  return {
    tab: QUEUE_TABS.find((tab) => tab === raw['tab']) ?? 'open',
    account: account.success ? account.data : null,
    q: typeof raw['q'] === 'string' ? raw['q'] : '',
    tx: tx.success ? tx.data : null,
  };
}

export function writeQueueSearch(search: QueueSearch): Record<string, unknown> {
  return {
    ...(search.tab !== 'open' ? { tab: search.tab } : {}),
    ...(search.account ? { account: search.account } : {}),
    ...(search.q !== '' ? { q: search.q } : {}),
    ...(search.tx ? { tx: search.tx } : {}),
  };
}

/** The period of the work lists. */
export type PeriodSearch = {
  readonly list: 'transactions' | 'receipts';
  readonly from: string | null;
  readonly to: string | null;
};

const day = (value: unknown): string | null =>
  typeof value === 'string' && isIsoDate(value) ? value : null;

export function readPeriodSearch(raw: Record<string, unknown>): PeriodSearch {
  return {
    list: raw['list'] === 'receipts' ? 'receipts' : 'transactions',
    from: day(raw['from']),
    to: day(raw['to']),
  };
}

export function writePeriodSearch(search: PeriodSearch): Record<string, unknown> {
  return {
    ...(search.list !== 'transactions' ? { list: search.list } : {}),
    ...(search.from ? { from: search.from } : {}),
    ...(search.to ? { to: search.to } : {}),
  };
}
