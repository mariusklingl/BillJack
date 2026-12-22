// What the address of the list holds: tab, search text, period, customer, sorting. Read leniently
// (anything unknown falls back), written only with values that differ from the default.
import { INVOICE_LIST_TABS, INVOICE_SORTS, type InvoiceListTab } from '@billjack/contracts';

export type InvoiceSort = (typeof INVOICE_SORTS)[number];

export type ListSearch = {
  readonly tab: InvoiceListTab;
  readonly q: string;
  /** `YYYY-MM-DD` or empty. */
  readonly from: string;
  readonly to: string;
  /** Empty: all customers. */
  readonly contactId: string;
  readonly sort: InvoiceSort;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[0-9a-f-]{36}$/i;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export function readListSearch(raw: Record<string, unknown>): ListSearch {
  const from = text(raw['from']);
  const to = text(raw['to']);
  const contactId = text(raw['contactId']);
  return {
    tab: INVOICE_LIST_TABS.find((tab) => tab === raw['tab']) ?? 'all',
    q: text(raw['q']),
    from: DAY.test(from) ? from : '',
    to: DAY.test(to) ? to : '',
    contactId: ID.test(contactId) ? contactId : '',
    sort: INVOICE_SORTS.find((sort) => sort === raw['sort']) ?? '-date',
  };
}

/** The search object for the address: defaults are left out so the plain list has a plain address. */
export function writeListSearch(search: ListSearch): Record<string, unknown> {
  return {
    ...(search.tab !== 'all' ? { tab: search.tab } : {}),
    ...(search.q !== '' ? { q: search.q } : {}),
    ...(search.from !== '' ? { from: search.from } : {}),
    ...(search.to !== '' ? { to: search.to } : {}),
    ...(search.contactId !== '' ? { contactId: search.contactId } : {}),
    ...(search.sort !== '-date' ? { sort: search.sort } : {}),
  };
}
