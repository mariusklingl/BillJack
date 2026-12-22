import { describe, expect, it } from 'vitest';
import { euerLineText, fold, matchesQuery } from './category-text.ts';

describe('category text helpers', () => {
  it('writes the EÜR line with and without a code', () => {
    expect(euerLineText({ lineNo: 50, kennzahl: '228' })).toBe('Zeile 50 · Kz 228');
    expect(euerLineText({ lineNo: 22, kennzahl: null })).toBe('Zeile 22');
  });

  it('folds case, umlauts and accents', () => {
    expect(fold('Büro-Größe Café')).toBe('buero-groesse cafe');
  });

  it('finds every word in name or explanation, in any order', () => {
    expect(matchesQuery('porto buero', 'Bürobedarf, Porto', null)).toBe(true);
    expect(matchesQuery('hosting', 'Hosting & Domains', 'Webserver')).toBe(true);
    expect(matchesQuery('webserver', 'Hosting & Domains', 'Webserver')).toBe(true);
    expect(matchesQuery('flug', 'Hosting & Domains', 'Webserver')).toBe(false);
    expect(matchesQuery('  ', 'Alles')).toBe(true);
  });
});
