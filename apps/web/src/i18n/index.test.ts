import { describe, expect, it } from 'vitest';
import { createTranslator, defineMessages } from './index.ts';

const t = createTranslator(
  defineMessages({
    close: 'Schließen',
    greeting: 'Hallo {name}',
    entries: { one: '{count} Eintrag', other: '{count} Einträge' },
    zero: { zero: 'Keine Einträge', one: 'Ein Eintrag', other: '{count} Einträge' },
  }),
);

describe('createTranslator', () => {
  it('returns plain messages and fills placeholders', () => {
    expect(t('close')).toBe('Schließen');
    expect(t('greeting', { name: 'Mira' })).toBe('Hallo Mira');
  });

  it('chooses the plural form with Intl.PluralRules', () => {
    expect(t('entries', { count: 1 })).toBe('1 Eintrag');
    expect(t('entries', { count: 0 })).toBe('0 Einträge');
    expect(t('entries', { count: 14 })).toBe('14 Einträge');
  });

  it('falls back to "other" when a category is missing', () => {
    expect(t('zero', { count: 0 })).toBe('0 Einträge');
  });

  it('leaves unknown placeholders and unknown keys visible', () => {
    expect(t('greeting')).toBe('Hallo {name}');
  });
});
