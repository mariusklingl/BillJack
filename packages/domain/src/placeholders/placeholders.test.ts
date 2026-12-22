import { describe, expect, it } from 'vitest';
import { findPlaceholders, resolvePlaceholders } from './placeholders.ts';

describe('resolvePlaceholders', () => {
  it('replaces known keys as text, also with spaces inside the braces', () => {
    const result = resolvePlaceholders('Rechnung {{document.number}} vom {{ document.date }}.', {
      'document.number': 'RE-1001',
      'document.date': '05.03.2027',
    });
    expect(result).toEqual({ text: 'Rechnung RE-1001 vom 05.03.2027.', unknown: [], missing: [] });
  });

  it('leaves unknown keys visible and reports them once', () => {
    const result = resolvePlaceholders('{{foo.bar}} und {{foo.bar}} und {{company.name}}', {
      'company.name': 'Nordlicht Webstudio',
    });
    expect(result.text).toBe('{{foo.bar}} und {{foo.bar}} und Nordlicht Webstudio');
    expect(result.unknown).toEqual(['foo.bar']);
    expect(result.missing).toEqual([]);
  });

  it('turns known keys without a value into an empty text and reports them', () => {
    const result = resolvePlaceholders('Hallo{{contact.greeting}}!', {
      'contact.greeting': '',
      'document.number': 'RE-1',
    });
    expect(result).toEqual({ text: 'Hallo!', unknown: [], missing: ['contact.greeting'] });
    expect(resolvePlaceholders('{{contact.name}}', {}).missing).toEqual(['contact.name']);
    expect(resolvePlaceholders('{{contact.name}}', { 'contact.name': null }).text).toBe('');
  });

  it('does not evaluate a value again and does not touch HTML', () => {
    const result = resolvePlaceholders('{{contact.name}} / {{document.number}}', {
      'contact.name': '{{document.number}}<script>alert(1)</script>',
      'document.number': 'RE-7',
    });
    expect(result.text).toBe('{{document.number}}<script>alert(1)</script> / RE-7');
    expect(result.unknown).toEqual([]);
  });

  it('does not treat special replacement patterns of String.replace as such', () => {
    const result = resolvePlaceholders('{{contact.name}}', { 'contact.name': "$& $1 $` $'" });
    expect(result.text).toBe("$& $1 $` $'");
  });

  it('ignores text that only looks similar', () => {
    const text = '{{ }} {document.number} {{Document.number}} {{document}}';
    expect(resolvePlaceholders(text, {})).toEqual({ text, unknown: [], missing: [] });
  });

  it('can be called repeatedly (no state in the pattern)', () => {
    for (let index = 0; index < 3; index += 1) {
      expect(resolvePlaceholders('{{document.number}}', { 'document.number': 'A' }).text).toBe('A');
    }
  });
});

describe('findPlaceholders', () => {
  it('lists distinct keys in order and marks the unknown ones', () => {
    expect(
      findPlaceholders('{{document.number}} {{x.y}} {{ document.number }} {{company.name}}'),
    ).toEqual([
      { key: 'document.number', known: true },
      { key: 'x.y', known: false },
      { key: 'company.name', known: true },
    ]);
    expect(findPlaceholders('kein Platzhalter')).toEqual([]);
  });
});
