import { describe, expect, it } from 'vitest';
import { readListSearch, writeListSearch } from './search-params.ts';

describe('search params of the receipt list', () => {
  it('falls back to the defaults for anything unknown', () => {
    expect(readListSearch({ tab: 'nonsense', direction: 7, from: 'x', categoryId: 'y' })).toEqual({
      tab: 'all',
      direction: 'expense',
      q: '',
      from: '',
      to: '',
      categoryId: '',
      sort: '-added',
    });
  });

  it('writes only what differs from the default, so the plain list has a plain address', () => {
    expect(writeListSearch(readListSearch({}))).toEqual({});
    const search = readListSearch({ tab: 'draft', direction: 'income', q: 'Papier' });
    expect(writeListSearch(search)).toEqual({ tab: 'draft', direction: 'income', q: 'Papier' });
  });
});
