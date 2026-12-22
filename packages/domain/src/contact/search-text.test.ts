import { describe, expect, it } from 'vitest';
import { buildSearchText, searchWords } from './search-text.ts';

describe('buildSearchText', () => {
  it('joins names, number, cities and e-mail addresses in lower case', () => {
    expect(
      buildSearchText({
        displayName: 'Tobias Lenz',
        number: 'K-454',
        firstName: 'Tobias',
        lastName: 'Lenz',
        organizationName: null,
        cities: ['Kiel'],
        emails: ['Tobias@Sonnenkorn.billjack.example'],
      }),
    ).toBe('tobias lenz k-454 tobias lenz kiel tobias@sonnenkorn.billjack.example');
  });

  it('skips missing parts', () => {
    expect(
      buildSearchText({
        displayName: 'Bäckerei Sonnenkorn',
        number: null,
        firstName: null,
        lastName: null,
        organizationName: 'Bäckerei Sonnenkorn',
        cities: [],
        emails: [],
      }),
    ).toBe('bäckerei sonnenkorn bäckerei sonnenkorn');
  });
});

describe('searchWords', () => {
  it('splits on whitespace and lower-cases', () => {
    expect(searchWords('  Sonnen  KIEL ')).toEqual(['sonnen', 'kiel']);
    expect(searchWords('   ')).toEqual([]);
  });
});
