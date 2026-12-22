import { CATEGORY_DETAIL_KEYS, CATEGORY_GROUPS } from '@billjack/contracts';
import { euerSchemaYears, placementOf, positionFitsDirection } from '@billjack/domain';
import { describe, expect, it } from 'vitest';
import { START_CATEGORIES } from './start-categories.ts';

/** `docs/business-rules.md` §11: name → line and first code of the form 2025. */
const SECTION_11: Record<string, readonly [number, string] | null> = {
  'Umsätze aus Rechnungen': [12, '111'],
  'Sonstige Einnahmen': [12, '111'],
  'Verkauf von Anlagevermögen': [19, '102'],
  'Umsatzsteuer-Erstattung vom Finanzamt': [18, '141'],
  Fremdleistungen: [29, '110'],
  'Software, Abos & Lizenzen': [50, '228'],
  'Hosting & Domains': [50, '228'],
  'Telefon & Internet': [43, '280'],
  'Miete, Coworking': [39, '150'],
  'Homeoffice-Tagespauschale (Eigenbeleg)': [66, '163'],
  'Beiträge, Gebühren, Versicherungen': [49, '223'],
  'Kontoführung & Zahlungsdienste': [60, '183'],
  'Bürobedarf, Porto, Fachliteratur': [51, '229'],
  'Werbung & Marketing': [54, '224'],
  Fortbildung: [45, '281'],
  'Rechts- und Steuerberatung, Buchführung': [46, '194'],
  'Reisekosten (Übernachtung, Nebenkosten)': [44, '221'],
  'Verpflegungsmehraufwand (Eigenbeleg)': [64, '171'],
  'Fahrtkosten (ÖPNV, Bahn, Flug, Taxi)': [70, '146'],
  'Fahrten mit privatem Fahrzeug (Eigenbeleg, Kilometerpauschale)': [71, '147'],
  Bewirtung: [63, '175'],
  Geschenke: [62, '174'],
  'Geringwertige Wirtschaftsgüter': [36, '132'],
  'Abschreibung Hardware, Möbel': [33, '130'],
  'Abschreibung Software über 800 €': [32, '131'],
  'Umsatzsteuer-Zahlung ans Finanzamt (§ 13b)': [58, '186'],
  'Sonstige Betriebsausgaben': [60, '183'],
  'Privatentnahme (auch private Steuern)': [106, '122'],
  // A private withdrawal of its own, read by the tax reserve.
  'Einkommensteuer / Vorauszahlung (privat)': [106, '122'],
  Privateinlage: [107, '123'],
  'Umbuchung zwischen eigenen Konten': null,
};

describe('start categories', () => {
  it('R-EUR-02: has exactly the categories of the table in the rules, on the lines of 2025', () => {
    expect(START_CATEGORIES.map((category) => category.name).toSorted()).toEqual(
      Object.keys(SECTION_11).toSorted(),
    );
    for (const category of START_CATEGORIES) {
      const expected = SECTION_11[category.name];
      if (expected === null || expected === undefined) {
        expect(category.euerPosition).toBeNull();
        continue;
      }
      expect(category.euerPosition).not.toBeNull();
      const placement = placementOf(category.euerPosition ?? '', 2025);
      expect([placement?.lineNo, placement?.kennzahl]).toEqual(expected);
    }
  });

  it('R-EUR-02: every position has a line in every shipped year', () => {
    for (const year of euerSchemaYears()) {
      for (const category of START_CATEGORIES) {
        for (const position of [category.euerPosition, category.euerPositionMemo]) {
          if (position) expect(placementOf(position, year)?.taxYear).toBe(year);
        }
      }
    }
  });

  it('R-EUR-03: "other income" also reports the "thereof" position', () => {
    const other = START_CATEGORIES.find((category) => category.key === 'other_income');
    expect(other?.euerPosition).toBe('euer.be.ku');
    expect(other?.euerPositionMemo).toBe('euer.be.ku_nicht_steuerbar');
  });

  it('R-EUR-10: details are required for hospitality, gifts, own vehicle trips and flat rates', () => {
    const details = (key: string) =>
      START_CATEGORIES.find((category) => category.key === key)?.requiredDetails;
    expect(details('hospitality')).toEqual(['occasion', 'participants', 'place']);
    expect(details('gifts')).toEqual(['recipient']);
    expect(details('private_vehicle_trips')).toEqual(['kilometers', 'route']);
    expect(details('meal_allowance')).toEqual(['days']);
    expect(details('home_office_flat')).toEqual(['days']);
  });

  it('keys are unique, groups and details valid, every position fits the direction', () => {
    const keys = START_CATEGORIES.map((category) => category.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const category of START_CATEGORIES) {
      expect(CATEGORY_GROUPS).toContain(category.group);
      expect(category.description.length).toBeGreaterThan(30);
      for (const detail of category.requiredDetails ?? []) {
        expect(CATEGORY_DETAIL_KEYS).toContain(detail);
      }
      if (category.euerPosition) {
        expect(positionFitsDirection(category.euerPosition, category.direction)).toBe(true);
      }
    }
  });

  it('marks the regularly recurring categories', () => {
    const recurring = START_CATEGORIES.filter((category) => category.isRecurringDefault).map(
      (category) => category.key,
    );
    expect(recurring).toEqual([
      'software_subscriptions',
      'hosting_domains',
      'phone_internet',
      'rent_coworking',
      'bank_fees',
    ]);
  });

  it('R-KU-06/R-EUR-03: a service paid without an invoice is led to an invoice, not to "other income"', () => {
    const text = (key: string) =>
      START_CATEGORIES.find((category) => category.key === key)?.description ?? '';
    expect(text('invoice_revenue')).not.toMatch(/ohne Rechnung gehören in „Sonstige Einnahmen“/);
    expect(text('invoice_revenue')).toMatch(/über eine Rechnung/);
    expect(text('other_income')).toMatch(/Leistungen an Kunden gehören nicht hierher/);
  });

  it('R-FRIST-02: income tax is led to the category the prepayments are counted on', () => {
    const prepayment = START_CATEGORIES.find(
      (category) => category.key === 'income_tax_prepayment',
    );
    for (const key of ['vat_payment', 'private_withdrawal']) {
      const text = START_CATEGORIES.find((category) => category.key === key)?.description ?? '';
      expect(text, key).toContain(`„${prepayment?.name ?? ''}“`);
    }
  });

  it('R-FRIST-02: a back payment for an earlier year is led away from the prepayments', () => {
    const text = (key: string) =>
      START_CATEGORIES.find((category) => category.key === key)?.description ?? '';
    const withdrawal = START_CATEGORIES.find((category) => category.key === 'private_withdrawal');
    expect(text('income_tax_prepayment')).toMatch(/Nachzahlung für ein abgelaufenes Jahr/);
    expect(text('income_tax_prepayment')).toContain(`„${withdrawal?.name ?? ''}“`);
    expect(text('private_withdrawal')).toMatch(/Nachzahlung für ein abgelaufenes Jahr/);
  });
});
