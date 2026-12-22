// What the address of the list holds: the role tab, the search text, the sorting. Read leniently
// (anything unknown falls back), written only with values that differ from the default.
import { CONTACT_ROLES, CONTACT_SORTS, type ContactRole } from '@billjack/contracts';

export type ListSearch = {
  readonly tab: 'all' | ContactRole;
  readonly q: string;
  readonly sort: (typeof CONTACT_SORTS)[number];
  readonly archived: boolean;
};

export function readListSearch(raw: Record<string, unknown>): ListSearch {
  const tab = CONTACT_ROLES.find((role) => role === raw['tab']) ?? 'all';
  const sort = CONTACT_SORTS.find((candidate) => candidate === raw['sort']) ?? 'name';
  return {
    tab,
    q: typeof raw['q'] === 'string' ? raw['q'] : '',
    sort,
    archived: raw['archived'] === true || raw['archived'] === 'true',
  };
}

/** The search object for the address: defaults are left out so the plain list has a plain address. */
export function writeListSearch(search: ListSearch): Record<string, unknown> {
  return {
    ...(search.tab !== 'all' ? { tab: search.tab } : {}),
    ...(search.q !== '' ? { q: search.q } : {}),
    ...(search.sort !== 'name' ? { sort: search.sort } : {}),
    ...(search.archived ? { archived: true } : {}),
  };
}
