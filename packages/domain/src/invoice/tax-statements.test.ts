import { describe, expect, it } from 'vitest';
import { findTaxStatements } from './tax-statements.ts';

describe('findTaxStatements', () => {
  it.each([
    ['Alle Preise zzgl. 19 % MwSt.', 'zzgl. 19 % MwSt.'],
    ['Preis zzgl. MwSt', 'zzgl. MwSt'],
    ['Betrag inkl. USt', 'inkl. USt'],
    ['Gesamt inkl. 19% Mehrwertsteuer', 'inkl. 19% Mehrwertsteuer'],
    ['Der Betrag enthält 7 % Umsatzsteuer.', 'enthält 7 % Umsatzsteuer'],
    ['19 % USt: 47,50 €', '19 % USt: 47,50 €'],
    ['MwSt. 19 %', 'MwSt. 19 %'],
    ['Alle Preise netto zzgl. gesetzlicher Umsatzsteuer.', 'zzgl. gesetzlicher Umsatzsteuer'],
    ['zuzüglich der gesetzlichen Mehrwertsteuer', 'zuzüglich der gesetzlichen Mehrwertsteuer'],
    ['USt: 47,50 €', 'USt: 47,50 €'],
    // Brackets, compounds and short words between tax word and figure (B5).
    ['Mehrwertsteuer (19 %): 19,00 €', 'Mehrwertsteuer (19 %): 19,00 €'],
    ['MwSt (19%)', 'MwSt (19%)'],
    ['MwSt-Satz 19 %', 'MwSt-Satz 19 %'],
    ['USt.-Betrag: 3,80 €', 'USt.-Betrag: 3,80 €'],
    ['Umsatzsteuer in Höhe von 19 %', 'Umsatzsteuer in Höhe von 19 %'],
    ['Umsatzsteuerbetrag 3,80 €', 'Umsatzsteuerbetrag 3,80 €'],
    ['Mehrwertsteuersatz: 7 %', 'Mehrwertsteuersatz: 7 %'],
    ['zzgl. 3,80 € MwSt.', 'zzgl. 3,80 € MwSt.'],
    ['Darin enthalten: 3,80 € USt', '3,80 € USt'],
    ['inkl. (19 %) MwSt', 'inkl. (19 %) MwSt'],
    [
      'Preis 20,00 € inklusive derzeit geltender Umsatzsteuer',
      'inklusive derzeit geltender Umsatzsteuer',
    ],
    ['19 % (MwSt.)', '19 % (MwSt.)'],
    ['Die MwSt. ist im Preis enthalten.', 'MwSt. ist im Preis enthalten'],
    ['Umsatzsteuer von 7 %', 'Umsatzsteuer von 7 %'],
    ['3,80 EUR Mehrwertsteuer', '3,80 EUR Mehrwertsteuer'],
  ])('R-KU-08: finds "%s"', (text, excerpt) => {
    const [first] = findTaxStatements(text);
    expect(first?.excerpt).toBe(excerpt);
  });

  it.each([
    'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
    'Gemäß § 19 UStG wird keine Umsatzsteuer ausgewiesen.',
    'Steuerfreie Leistung nach § 19 Abs. 1 UStG (Kleinunternehmerregelung).',
    'Diese Leistung ist umsatzsteuerfrei.',
    'Nicht im Inland steuerbare Leistung. Steuerschuldnerschaft des Leistungsempfängers.',
    'Die Leistung ist nicht steuerbar.',
    'Im Rechnungsbetrag ist keine Umsatzsteuer enthalten.',
    'Ohne Umsatzsteuer nach § 19 UStG.',
    'USt-IdNr.: DE123456789',
    'Ihre USt-IdNr. DK12345678',
    'Umsatzsteuer-Identifikationsnummer: DK12345678',
    'Steuernummer 12/345/67890',
    'Sie erhalten 19 % Rabatt auf die Wartung.',
    'Rechnung für Juni 2027, zahlbar innerhalb von 14 Tagen.',
    'Zzgl. Reisekosten nach Aufwand.',
    'Inklusive 3 Stunden Support von 19,00 € je Stunde.',
  ])('R-KU-08: does not find anything in "%s"', (text) => {
    expect(findTaxStatements(text)).toEqual([]);
  });

  it('R-KU-08: reports every place with its position', () => {
    const text = 'Netto zzgl. MwSt. – Gesamt inkl. USt';
    const matches = findTaxStatements(text);
    expect(matches.map((match) => match.excerpt)).toEqual(['zzgl. MwSt.', 'inkl. USt']);
    expect(text.slice(matches[1]?.index)).toBe('inkl. USt');
  });
});
