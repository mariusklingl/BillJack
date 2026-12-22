import { readFileSync } from 'node:fs';
import { euerSchemaFileSchema } from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import {
  euerSchemaFor,
  euerSchemaYears,
  isKnownPosition,
  listPositions,
  placementOf,
  positionFitsDirection,
} from './schema.ts';
import { schema2025 } from './data/schema-2025.ts';
import { schema2026 } from './data/schema-2026.ts';

const fileOf = (year: number): unknown =>
  JSON.parse(
    readFileSync(new URL(`../../../../../euer-schema/${year}.json`, import.meta.url), 'utf8'),
  );

/** The lines of the EÜR as an export of an accounting program shows it. */
const EXPORT_LINES = [
  12, 13, 15, 16, 17, 18, 19, 20, 21, 23, 27, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41,
  43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 60, 62, 63, 64, 65, 67, 68, 69,
  70, 71, 72, 73, 75, 76, 77, 97, 106, 107,
];

/** `docs/business-rules.md` §11: position → line and (first) code of the form 2025. */
const SECTION_11: readonly [string, number, string][] = [
  ['euer.be.ku', 12, '111'],
  ['euer.be.ku_nicht_steuerbar', 13, '119'],
  ['euer.be.anlagenabgang', 19, '102'],
  ['euer.be.ust_erstattung', 18, '141'],
  ['euer.ba.fremdleistungen', 29, '110'],
  ['euer.ba.edv_laufend', 50, '228'],
  ['euer.ba.telekommunikation', 43, '280'],
  ['euer.ba.miete_raum', 39, '150'],
  ['euer.ba.tagespauschale', 66, '163'],
  ['euer.ba.beitraege', 49, '223'],
  ['euer.ba.uebrige', 60, '183'],
  ['euer.ba.arbeitsmittel', 51, '229'],
  ['euer.ba.werbung', 54, '224'],
  ['euer.ba.fortbildung', 45, '281'],
  ['euer.ba.beratung', 46, '194'],
  ['euer.ba.reise_uebernachtung', 44, '221'],
  ['euer.ba.verpflegung', 64, '171'],
  ['euer.ba.fahrt_sonstige', 70, '146'],
  ['euer.ba.fahrt_privatkfz', 71, '147'],
  ['euer.ba.bewirtung', 63, '175'],
  ['euer.ba.geschenke', 62, '174'],
  ['euer.ba.gwg', 36, '132'],
  ['euer.ba.afa_beweglich', 33, '130'],
  ['euer.ba.afa_immateriell', 32, '131'],
  ['euer.ba.ust_zahlung', 58, '186'],
  ['euer.privat.entnahmen', 106, '122'],
  ['euer.privat.einlagen', 107, '123'],
];

describe('EÜR schema files', () => {
  it.each([2025, 2026])(
    'R-EUR-02: %i passes the file schema and is not marked verified',
    (year) => {
      const parsed = euerSchemaFileSchema.parse(fileOf(year));
      expect(parsed.taxYear).toBe(year);
      expect(parsed.verified).toBe(false);
      expect(parsed.source.length).toBeGreaterThan(10);
    },
  );

  it('R-EUR-02: the file in the repository root equals its mirror in the domain package', () => {
    expect(fileOf(2025)).toEqual(schema2025);
    expect(fileOf(2026)).toEqual(schema2026);
  });

  it.each([2025, 2026])('R-EUR-02: %i has every line of the export schema', (year) => {
    const lineNos = euerSchemaFor(year).schema.lines.map((line) => line.lineNo);
    expect(EXPORT_LINES.filter((lineNo) => !lineNos.includes(lineNo))).toEqual([]);
  });

  it('R-EUR-04: totals and the result are computed from lines, "thereof" is never summed', () => {
    const { schema } = euerSchemaFor(2025);
    const sumBe = schema.lines.find((line) => line.positionKey === 'euer.sum.be');
    expect(sumBe?.sumOf?.some((part) => part.lineNo === 13)).toBe(false);
    expect(sumBe?.sumOf?.some((part) => part.lineNo === 12)).toBe(true);
    const profit = schema.lines.find((line) => line.positionKey === 'euer.sum.gewinn');
    expect(profit?.sumOf).toEqual([
      { lineNo: 76, sign: '+' },
      { lineNo: 77, sign: '-' },
    ]);
  });
});

describe('placementOf', () => {
  it.each(SECTION_11)(
    'R-EUR-02: %s lands on line %i (code %s) in 2025',
    (key, lineNo, kennzahl) => {
      const placement = placementOf(key, 2025);
      expect(placement).toMatchObject({ taxYear: 2025, lineNo, kennzahl, verified: false });
    },
  );

  it('knows no position that is not in the schema', () => {
    expect(placementOf('euer.ba.nope', 2025)).toBeNull();
  });
});

describe('euerSchemaFor', () => {
  it('R-EUR-02: returns the year itself without the fallback mark', () => {
    expect(euerSchemaFor(2026)).toMatchObject({ fallback: false, schema: { taxYear: 2026 } });
  });

  it('R-EUR-02: a year without a file uses the youngest before it, marked as fallback', () => {
    expect(euerSchemaFor(2031)).toMatchObject({ fallback: true, schema: { taxYear: 2026 } });
    expect(placementOf('euer.ba.edv_laufend', 2031)?.taxYear).toBe(2026);
  });

  it('a year before the first file uses the first one, marked as fallback', () => {
    expect(euerSchemaFor(2021)).toMatchObject({ fallback: true, schema: { taxYear: 2025 } });
    expect(euerSchemaYears()).toEqual([2025, 2026]);
  });
});

describe('listPositions / isKnownPosition / positionFitsDirection', () => {
  it('lists the positions in the order of the form', () => {
    const lines = listPositions(2025).map((position) => position.placement.lineNo);
    expect(lines).toEqual(lines.toSorted((a, b) => a - b));
    expect(listPositions(2025).some((position) => position.key === 'euer.sum.gewinn')).toBe(true);
  });

  it('knows positions of any year, not unknown ones', () => {
    expect(isKnownPosition('euer.ba.edv_laufend')).toBe(true);
    expect(isKnownPosition('euer.ba.nope')).toBe(false);
  });

  it('matches positions with directions', () => {
    expect(positionFitsDirection('euer.be.ku', 'income')).toBe(true);
    expect(positionFitsDirection('euer.be.ku', 'expense')).toBe(false);
    expect(positionFitsDirection('euer.ba.gwg', 'expense')).toBe(true);
    expect(positionFitsDirection('euer.ba.gwg', 'income')).toBe(false);
    expect(positionFitsDirection('euer.privat.entnahmen', 'private_withdrawal')).toBe(true);
    expect(positionFitsDirection('euer.privat.entnahmen', 'private_deposit')).toBe(false);
    expect(positionFitsDirection('euer.privat.einlagen', 'private_deposit')).toBe(true);
    expect(positionFitsDirection('euer.ba.gwg', 'neutral')).toBe(false);
  });
});
