import { describe, expect, it } from 'vitest';
import { accountBalance, bankBalanceDifference, lowestDailyBalance } from './balance.ts';
import { fingerprintInput, planImport, sequenceRows } from './fingerprint.ts';
import { N26_HEADER } from './n26.ts';
import { readImportFile } from './read-file.ts';
import { n26Profile } from './n26.ts';

const header = N26_HEADER.join(',');
const line = (date: string, amount: string, name = 'Muster Hosting GmbH') =>
  `${date},${date},${name},,Presentment,Hosting,Konto,${amount},,,`;

describe('R-BANK-01: header check and whole file', () => {
  it('reads a file of invented lines', () => {
    const result = readImportFile(
      n26Profile,
      `${header}\n${line('2027-01-05', '-107.1')}\n${line('2027-01-06', '250.00')}\n`,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows.map((row) => row.ok && row.movement.amountCents)).toEqual([-10710, 25000]);
    const first = result.rows[0];
    expect(first?.ok && first.raw['Partner Name']).toBe('Muster Hosting GmbH');
    expect(first?.line).toBe(2);
  });

  it.each([
    ['a missing column', N26_HEADER.slice(0, 10).join(',')],
    ['an extra column', `${header},Extra`],
    ['swapped columns', [N26_HEADER[1], N26_HEADER[0], ...N26_HEADER.slice(2)].join(',')],
    ['a renamed column', header.replace('Partner Iban', 'IBAN')],
  ])('refuses the whole file for %s', (_name, wrongHeader) => {
    const result = readImportFile(n26Profile, `${wrongHeader}\n${line('2027-01-05', '1.00')}\n`);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('header');
    expect(result.expected).toEqual(N26_HEADER);
    expect(result.found.join(',')).toBe(wrongHeader);
  });

  it('keeps unreadable lines apart with line number, problem and raw text', () => {
    const text = `${header}\n${line('2027-01-05', '-14;85')}\n${line('2027-06-1', '5.00')}\na,b\n${line('2027-01-09', '1.50')}\n`;
    const result = readImportFile(n26Profile, text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows.map((row) => (row.ok ? 'ok' : row.problem))).toEqual([
      'amount_invalid',
      'booking_date_invalid',
      'column_count',
      'ok',
    ]);
    expect(result.rows.map((row) => row.line)).toEqual([2, 3, 4, 5]);
  });
});

describe('R-BANK-02: fingerprint', () => {
  it('trims and normalizes, and cannot confuse neighbouring values', () => {
    expect(fingerprintInput([' a ', 'b'])).toBe(fingerprintInput(['a', 'b']));
    expect(fingerprintInput(['e\u0301'])).toBe(fingerprintInput(['\u00e9']));
    expect(fingerprintInput(['a,b', ''])).not.toBe(fingerprintInput(['a', 'b,']));
    expect(fingerprintInput(['a', 'b'])).not.toBe(fingerprintInput(['ab', '']));
    expect(fingerprintInput(['a', ''])).not.toBe(fingerprintInput(['a']));
  });

  it('numbers identical fingerprints of a file in file order', () => {
    const rows = sequenceRows([
      { fingerprint: 'x' },
      { fingerprint: 'y' },
      { fingerprint: 'x' },
      { fingerprint: 'x' },
    ]);
    expect(rows.map((row) => row.seq)).toEqual([1, 1, 2, 3]);
  });
});

describe('R-BANK-03: what is new', () => {
  const row = (fingerprint: string, seq: number, date = '2027-02-01', amount = -100) => ({
    fingerprint,
    seq,
    bookingDate: date,
    amountCents: amount,
  });

  it('everything is new in an empty account', () => {
    const plan = planImport([row('a', 1), row('a', 2, '2027-02-03', 250)], new Map());
    expect(plan.fresh).toHaveLength(2);
    expect(plan.existing).toHaveLength(0);
    expect(plan).toMatchObject({ inCents: 250, outCents: -100 });
    expect(plan.period).toEqual({ from: '2027-02-01', to: '2027-02-03' });
  });

  it('the same file twice: nothing is new', () => {
    const plan = planImport(
      [row('a', 1), row('b', 1)],
      new Map([
        ['a', 1],
        ['b', 1],
      ]),
    );
    expect(plan.fresh).toHaveLength(0);
    expect(plan.existing).toHaveLength(2);
    expect(plan).toMatchObject({ inCents: 0, outCents: 0 });
  });

  it('three identical lines after an import with two: exactly one is new', () => {
    const plan = planImport([row('a', 1), row('a', 2), row('a', 3)], new Map([['a', 2]]));
    expect(plan.fresh.map((r) => r.seq)).toEqual([3]);
    expect(plan.existing.map((r) => r.seq)).toEqual([1, 2]);
  });

  it('no rows, no period', () => {
    expect(planImport([], new Map()).period).toBeNull();
  });
});

describe('R-BANK-06: balance', () => {
  it('opening balance + movements', () => {
    expect(accountBalance(10000, [-2500, 700, -1])).toBe(8199);
    expect(accountBalance(0, [])).toBe(0);
  });

  it('R-GOBD-08: finds the lowest balance at the end of any day, not only the last one', () => {
    // 100,00 € paid in on 1 March; 100,00 € taken out dated 1 February: today's balance is 0,
    // but on 1 February the cash box would have held −100,00 €.
    expect(
      lowestDailyBalance(0, [
        { date: '2027-03-01', sumCents: 10000 },
        { date: '2027-02-01', sumCents: -10000 },
      ]),
    ).toBe(-10000);
    // The same day counts as a whole: in and out on one day are fine.
    expect(
      lowestDailyBalance(0, [
        { date: '2027-02-01', sumCents: -10000 },
        { date: '2027-02-01', sumCents: 10000 },
      ]),
    ).toBe(0);
    expect(lowestDailyBalance(5000, [])).toBe(5000);
    expect(lowestDailyBalance(5000, [{ date: '2027-01-02', sumCents: 2000 }])).toBe(5000);
    expect(
      lowestDailyBalance(5000, [
        { date: '2027-01-02', sumCents: -4000 },
        { date: '2027-01-03', sumCents: -500 },
        { date: '2027-01-04', sumCents: 9000 },
      ]),
    ).toBe(500);
  });

  it('the difference to the bank balance', () => {
    expect(bankBalanceDifference(8199, 10000, -1801)).toBe(0);
    expect(bankBalanceDifference(9000, 10000, -1801)).toBe(801);
  });
});
