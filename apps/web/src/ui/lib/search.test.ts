import { describe, expect, it } from 'vitest';
import { fold, matches, splitMatch } from './search.ts';

describe('search folding', () => {
  it('treats umlaut spellings alike and ignores case', () => {
    expect(matches('baeckerei', 'Bäckerei Sonnenkorn')).toBe(true);
    expect(matches('Bäcker', 'Baeckerei')).toBe(true);
    expect(matches('strasse', 'Werftstraße 8')).toBe(true);
    expect(matches('xyz', 'Bäckerei')).toBe(false);
  });

  it('matches an empty query and searches every given text', () => {
    expect(matches('', 'x')).toBe(true);
    expect(matches('1003', 'Holzwerk GmbH', 'Kundennr. 1003')).toBe(true);
    expect(matches('1003', 'Holzwerk GmbH', undefined)).toBe(false);
  });

  it('maps folded positions back to the original', () => {
    expect(fold('Bä').origin).toEqual([0, 1, 1]);
  });

  it('splits the match in the original text', () => {
    expect(splitMatch('back', 'Bäckerei')).toBeNull();
    expect(splitMatch('baeck', 'Bäckerei')).toEqual({ before: '', hit: 'Bäck', after: 'erei' });
    expect(splitMatch('holz', 'Tischlerei Holzwerk')).toEqual({
      before: 'Tischlerei ',
      hit: 'Holz',
      after: 'werk',
    });
    expect(splitMatch('', 'x')).toBeNull();
  });
});
