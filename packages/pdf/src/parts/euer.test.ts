import type { EuerReport } from '@billjack/contracts';
import { calculateEuer, euerSchemaFor, formatMoney, type EuerBooking } from '@billjack/domain';
import { describe, expect, it } from 'vitest';
import { renderEuerPdf } from '../index.ts';
import { countOf, readPdf } from '../testing/pdf-reader.ts';

// An invented year: three invoice payments, office supplies, hospitality and nothing private.
const base = {
  allocationId: null,
  transactionId: null,
  recognizedOn: '2026-04-01',
  tenDayRule: false,
  positionKey: null,
  privateCents: 0,
  paidPrivately: false,
  taxableDomestic: null,
  refundOfEarlierYear: false,
  giftRecipient: null,
} as const;
const bookings: EuerBooking[] = [
  {
    ...base,
    bookingId: 'a',
    origin: 'invoice',
    categoryId: null,
    amountCents: 1_200_00,
    taxableDomestic: true,
  },
  {
    ...base,
    bookingId: 'b',
    origin: 'invoice',
    categoryId: null,
    amountCents: 800_00,
    taxableDomestic: true,
  },
  { ...base, bookingId: 'c', origin: 'receipt', categoryId: 'office', amountCents: -318_45 },
  { ...base, bookingId: 'd', origin: 'receipt', categoryId: 'hospitality', amountCents: -100_00 },
];
const categories = [
  {
    id: 'office',
    direction: 'expense',
    euerPosition: 'euer.ba.arbeitsmittel',
    euerPositionMemo: null,
  },
  {
    id: 'hospitality',
    direction: 'expense',
    euerPosition: 'euer.ba.bewirtung',
    euerPositionMemo: null,
  },
] as const;

function reportOf(year: number): EuerReport {
  const { schema, fallback } = euerSchemaFor(year);
  const result = calculateEuer({ schema, bookings, categories: [...categories] });
  return {
    taxYear: year,
    period: { kind: 'year', from: `${String(year)}-01-01`, to: `${String(year)}-12-31` },
    schema: { taxYear: schema.taxYear, verified: schema.verified, fallback, source: schema.source },
    source: 'live',
    lines: result.lines,
    unassigned: result.unassigned,
    totals: result.totals,
    reconciliation: result.reconciliation,
    elster: result.elster,
    totalTurnoverCents: 2_000_00,
    unallocatedTransactions: 0,
    incomeType: 'freelance',
    lock: null,
  };
}

const money = (cents: number) => formatMoney(cents).replace('\u00a0', ' ');

describe('the EÜR as PDF (RPT-04)', () => {
  it('shows the lines with values, the sums and always Entnahmen and Einlagen', async () => {
    const report = reportOf(2026);
    const pdf = await readPdf(
      await renderEuerPdf({
        report,
        companyName: 'Nordlicht Webstudio',
        asOf: '2027-01-15T09:00:00.000Z',
        closed: false,
      }),
    );
    expect(pdf.text).toContain('Einnahmenüberschussrechnung 2026');
    expect(pdf.text).toContain('Zeitraum 01.01.2026 – 31.12.2026');
    expect(pdf.text).toContain('Stand 15.01.2027');
    expect(pdf.text).toContain(money(2_000_00));
    expect(pdf.text).toContain(money(318_45));
    // Hospitality 70/30 (R-EUR-10): the deductible part on the line, the rest apart.
    expect(pdf.text).toContain(money(70_00));
    expect(pdf.text).toContain('davon nicht abziehbar');
    expect(pdf.text).toContain(money(report.totals.profitCents));
    expect(pdf.text).toContain('Entnahmen');
    expect(pdf.text).toContain('Einlagen');
    expect(pdf.text).toContain('Gesamtumsatz nach § 19 UStG');
    // Lines without a value are left out.
    expect(pdf.text).not.toContain('Telekommunikation');
  });

  it('R-EUR-02: an unchecked schema carries the note to compare the line numbers', async () => {
    const unchecked = await readPdf(
      await renderEuerPdf({
        report: reportOf(2026),
        companyName: 'Nordlicht Webstudio',
        asOf: '2027-01-15T09:00:00.000Z',
        closed: false,
      }),
    );
    expect(
      countOf(unchecked.text, 'Vergleiche sie vor der Abgabe mit dem amtlichen Vordruck'),
    ).toBe(1);
    const report = reportOf(2026);
    const checked = await readPdf(
      await renderEuerPdf({
        report: { ...report, schema: { ...report.schema, verified: true } },
        companyName: 'Nordlicht Webstudio',
        asOf: '2027-01-15T09:00:00.000Z',
        closed: false,
      }),
    );
    expect(checked.text).not.toContain('amtlichen Vordruck');
  });

  it('R-EUR-07: a closed year says so, and the same input gives the same bytes', async () => {
    const input = {
      report: reportOf(2026),
      companyName: 'Nordlicht Webstudio',
      asOf: '2027-06-14T07:58:00.000Z',
      closed: true,
    } as const;
    const first = await renderEuerPdf(input);
    const second = await renderEuerPdf(input);
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true);
    expect((await readPdf(first)).text).toContain('Abgeschlossen am 14.06.2027');
  });
});
