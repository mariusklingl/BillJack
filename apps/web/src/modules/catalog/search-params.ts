// What the address of the list holds: the kind filter, the search text, the sorting. Read
// leniently (anything unknown falls back), written only with values that differ from the default.
import { PRODUCT_KINDS, PRODUCT_SORTS, type ProductKind } from '@billjack/contracts';

export type ListSearch = {
  readonly kind: 'all' | ProductKind;
  readonly q: string;
  readonly sort: (typeof PRODUCT_SORTS)[number];
  readonly archived: boolean;
};

export function readListSearch(raw: Record<string, unknown>): ListSearch {
  const kind = PRODUCT_KINDS.find((candidate) => candidate === raw['kind']) ?? 'all';
  const sort = PRODUCT_SORTS.find((candidate) => candidate === raw['sort']) ?? 'name';
  return {
    kind,
    q: typeof raw['q'] === 'string' ? raw['q'] : '',
    sort,
    archived: raw['archived'] === true || raw['archived'] === 'true',
  };
}

/** The search object for the address: defaults are left out so the plain list has a plain address. */
export function writeListSearch(search: ListSearch): Record<string, unknown> {
  return {
    ...(search.kind !== 'all' ? { kind: search.kind } : {}),
    ...(search.q !== '' ? { q: search.q } : {}),
    ...(search.sort !== 'name' ? { sort: search.sort } : {}),
    ...(search.archived ? { archived: true } : {}),
  };
}
