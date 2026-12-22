// The reminder / dunning letter: letterhead and info block of the invoices,
// the text, the amounts as entered (R-MAHN-01) and the GiroCode over the total when given.
import { buildEpcPayload } from '@billjack/domain';
import { describe, expect, it } from 'vitest';
import { renderDunningPdf, type DunningPdfInput } from './index.ts';
import { invoice, layout } from './testing/fixtures.ts';
import { readPdf } from './testing/pdf-reader.ts';

const input: DunningPdfInput = {
  document: { ...invoice, number: 'RE-1001', invoiceDate: '2027-03-05' },
  title: '1. Mahnung',
  invoiceDate: '2027-01-05',
  dueDate: '2027-01-19',
  paymentDeadline: '2027-03-12',
  letterText: 'Guten Tag,\n\ndie Rechnung RE-1001 ist noch offen.',
  openCents: 25_500,
  feeCents: 500,
  interestCents: 0,
  totalCents: 26_000,
};

describe('renderDunningPdf', () => {
  it('prints title, text, dates and the amounts as entered (R-MAHN-01)', async () => {
    const { text } = await readPdf(await renderDunningPdf(input, layout));
    for (const part of [
      '1. Mahnung',
      'die Rechnung RE-1001 ist noch offen.',
      'Rechnungsnr.',
      'RE-1001',
      '05.03.2027',
      '19.01.2027',
      'Zahlbar bis',
      '12.03.2027',
      'Offener Betrag',
      '255,00',
      'Gebühr',
      '5,00',
      '260,00',
    ]) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain('Zinsen');
    expect(text).not.toContain('Pos.');
  });

  it('draws a GiroCode when given and stays deterministic', async () => {
    const payload = buildEpcPayload({
      name: 'Nordlicht Webstudio',
      iban: 'DE89370400440532013000',
      bic: null,
      amountCents: 26_000,
      remittance: 'RE-1001',
    });
    if (payload === null) throw new Error('payload expected');
    const a = await renderDunningPdf(input, layout, { logo: null, paymentCode: { payload } });
    const b = await renderDunningPdf(input, layout, { logo: null, paymentCode: { payload } });
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    const { text } = await readPdf(a);
    expect(text).toContain('Mit der Banking-App scannen');
  });
});
