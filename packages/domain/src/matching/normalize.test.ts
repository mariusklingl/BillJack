import { describe, expect, it } from 'vitest';
import {
  documentNumberPattern,
  namesSimilar,
  normalizeText,
  referenceMentions,
} from './normalize.ts';

describe('normalizeText', () => {
  it('lower case, letters and digits, single spaces', () => {
    expect(normalizeText('  CLOUDHOST*AG  Rechnung:  RE-675 ')).toBe(
      'cloudhost ag rechnung re 675',
    );
    expect(normalizeText(null)).toBe('');
  });
});

describe('ALC-02: document numbers in the reference', () => {
  // The spellings seen in bank exports in practice.
  it.each([
    ['Re- 675', 'RE-675'],
    ['RE 677', 'RE-677'],
    ['RE -678', 'RE-678'],
    ['RE.681', 'RE-681'],
    ['RE-680', 'RE-680'],
    ['Rechnung re675 vielen Dank', 'RE-675'],
    ['Zahlung zu RE-0042', 'RE-42'],
    ['RE 2027-0042', 'RE-2027-0042'],
  ])('"%s" mentions %s', (reference, number) => {
    expect(referenceMentions(reference, number)).toBe(true);
  });

  it.each([
    ['RE-6750', 'RE-675'],
    ['RE-1675', 'RE-675'],
    ['XRE-675', 'RE-675'],
    ['Rechnung 675', 'RE-675'],
    ['RE-675', 'RE-676'],
  ])('"%s" does not mention %s', (reference, number) => {
    expect(referenceMentions(reference, number)).toBe(false);
  });

  it('gives no pattern for numbers that are too short to be told apart', () => {
    expect(documentNumberPattern('7')).toBeNull();
    expect(documentNumberPattern('A1')).toBeNull();
    expect(documentNumberPattern(null)).toBeNull();
    expect(documentNumberPattern('R-12')).not.toBeNull();
  });

  it('treats characters of a number as plain text, never as an expression', () => {
    expect(referenceMentions('RE 1.2', 'RE.*')).toBe(false);
    expect(referenceMentions('RE 12', 'RE(12)')).toBe(true);
  });
});

describe('ALC-02: similar names', () => {
  it.each([
    ['CLOUDHOST*AG', 'Cloudhost AG'],
    ['Tischlerei Holzwerk GmbH', 'TISCHLEREI HOLZWERK'],
    ['NORDHANDELJENSEN', 'Nordhandel Jensen'],
  ])('%s ~ %s', (a, b) => {
    expect(namesSimilar(a, b)).toBe(true);
  });

  it.each([
    ['Muster GmbH', 'Andere GmbH'],
    ['AG', 'AG'],
    [null, 'Cloudhost AG'],
  ])('%s ≁ %s', (a, b) => {
    expect(namesSimilar(a, b)).toBe(false);
  });
});
