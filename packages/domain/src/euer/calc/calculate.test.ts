import { describe, expect, it } from 'vitest';
import { euerSchemaFor } from '../schema/index.ts';
import {
  calculateEuer,
  giftTotals,
  type EuerBooking,
  type EuerCalculation,
  type EuerCategory,
} from './calculate.ts';

// Invented categories pointing to the positions of the start set (docs/business-rules.md §11).
const CATEGORIES = {
  sales: { direction: 'income', euerPosition: 'euer.be.ku', euerPositionMemo: null },
  otherIncome: {
    direction: 'income',
    euerPosition: 'euer.be.ku',
    euerPositionMemo: 'euer.be.ku_nicht_steuerbar',
  },
  services: { direction: 'expense', euerPosition: 'euer.ba.fremdleistungen' },
  phone: { direction: 'expense', euerPosition: 'euer.ba.telekommunikation' },
  training: { direction: 'expense', euerPosition: 'euer.ba.fortbildung' },
  fees: { direction: 'expense', euerPosition: 'euer.ba.beitraege' },
  software: { direction: 'expense', euerPosition: 'euer.ba.edv_laufend' },
  hosting: { direction: 'expense', euerPosition: 'euer.ba.edv_laufend' },
  office: { direction: 'expense', euerPosition: 'euer.ba.arbeitsmittel' },
  marketing: { direction: 'expense', euerPosition: 'euer.ba.werbung' },
  bank: { direction: 'expense', euerPosition: 'euer.ba.uebrige' },
  gwg: { direction: 'expense', euerPosition: 'euer.ba.gwg' },
  hospitality: { direction: 'expense', euerPosition: 'euer.ba.bewirtung' },
  gifts: { direction: 'expense', euerPosition: 'euer.ba.geschenke' },
  withdrawal: { direction: 'private_withdrawal', euerPosition: 'euer.privat.entnahmen' },
  deposit: { direction: 'private_deposit', euerPosition: 'euer.privat.einlagen' },
  transfer: { direction: 'neutral', euerPosition: null },
  /** An own category whose position the schema does not know. */
  unknown: { direction: 'expense', euerPosition: 'euer.ba.gibt_es_nicht' },
} as const;
type CategoryKey = keyof typeof CATEGORIES;

const categories: EuerCategory[] = Object.entries(CATEGORIES).map(([id, value]) => ({
  id,
  direction: value.direction,
  euerPosition: value.euerPosition,
  euerPositionMemo: 'euerPositionMemo' in value ? value.euerPositionMemo : null,
}));

let sequence = 0;
function booking(overrides: Partial<EuerBooking> & Pick<EuerBooking, 'amountCents'>): EuerBooking {
  sequence += 1;
  return {
    bookingId: `b${String(sequence)}`,
    allocationId: null,
    transactionId: null,
    recognizedOn: '2026-05-04',
    tenDayRule: false,
    origin: 'receipt',
    categoryId: null,
    positionKey: null,
    privateCents: 0,
    paidPrivately: false,
    taxableDomestic: null,
    refundOfEarlierYear: false,
    giftRecipient: null,
    ...overrides,
  };
}

const invoicePayment = (amountCents: number, taxableDomestic = true) =>
  booking({ origin: 'invoice', amountCents, taxableDomestic });
const expense = (category: CategoryKey, cents: number, overrides: Partial<EuerBooking> = {}) =>
  booking({ categoryId: category, amountCents: -cents, ...overrides });
const direct = (category: CategoryKey, amountCents: number) =>
  booking({ origin: 'direct', categoryId: category, amountCents });

const times = (count: number, make: () => EuerBooking): EuerBooking[] =>
  Array.from({ length: count }, make);

const schema2026 = euerSchemaFor(2026).schema;
const calculate = (bookings: EuerBooking[]): EuerCalculation =>
  calculateEuer({ schema: schema2026, bookings, categories });

const line = (result: EuerCalculation, lineNo: number) => {
  const found = result.lines.find((candidate) => candidate.lineNo === lineNo);
  if (!found) throw new Error(`no line ${String(lineNo)}`);
  return found;
};

/** Σ entries of every line = its value (the drill-down never disagrees with the line). */
function expectDrillDownAddsUp(result: EuerCalculation): void {
  for (const current of result.lines) {
    if (current.kind === 'sum') continue;
    const entries = result.entries.filter((entry) => entry.lineNo === current.lineNo);
    expect(entries.reduce((sum, entry) => sum + entry.valueCents, 0)).toBe(current.valueCents);
    expect(entries.reduce((sum, entry) => sum + entry.nonDeductibleCents, 0)).toBe(
      current.nonDeductibleCents,
    );
    expect(entries).toHaveLength(current.bookingCount);
    expect(current.shares.reduce((sum, share) => sum + share.valueCents, 0)).toBe(
      current.valueCents,
    );
  }
  const unassigned = result.entries.filter((entry) => entry.lineNo === null);
  expect(unassigned.reduce((sum, entry) => sum + entry.valueCents, 0)).toBe(
    result.unassigned.amountCents,
  );
}

/** Every cent of the money flows lands exactly once (or is excluded on purpose). */
function expectReconciled(result: EuerCalculation): void {
  const r = result.reconciliation;
  expect(r.cashFlowCents + r.nonCashIncomeCents - r.nonCashExpenseCents).toBe(
    r.incomeCents -
      r.expenseCents -
      r.withdrawalFlowCents +
      r.depositFlowCents +
      r.neutralCents +
      r.privateUseCents +
      r.unassignedCents,
  );
}

describe('R-EUR-08: reference year (invented bookings with the sums of the example year 2026)', () => {
  // The sums of the example EÜR 2026 of the design mock-ups (lines
  // 50/60 as in the current form): 12 = 18.940,00 · 29 = 1.150,00 · 43 = 239,88 · 45 = 390,00 ·
  // 49 = 226,90 · 50 = 548,40 · 51 = 318,45 · 54 = 412,00 · 60 = 58,80 → 75 = 3.344,43 ·
  // 97 = 15.595,57 · 106 = 12.600,00 · 107 = 1.150,00. Every single booking is invented.
  const bookings = [
    ...times(70, () => invoicePayment(260_00)),
    invoicePayment(740_00),
    expense('services', 500_00),
    expense('services', 400_00),
    expense('services', 250_00),
    ...times(12, () => expense('phone', 19_99)),
    expense('training', 290_00),
    expense('training', 100_00),
    expense('fees', 150_00),
    expense('fees', 76_90),
    ...times(12, () => expense('software', 11_90)),
    ...times(13, () => expense('hosting', 31_20)),
    ...times(8, () => expense('office', 35_00)),
    expense('office', 38_45),
    expense('marketing', 200_00),
    expense('marketing', 150_00),
    expense('marketing', 62_00),
    ...times(12, () => direct('bank', -4_90)),
    ...times(12, () => direct('withdrawal', -1_050_00)),
    direct('deposit', 1_000_00),
    direct('deposit', 150_00),
    // Transfers between own accounts count nowhere (R-EUR-05).
    direct('transfer', -2_000_00),
    direct('transfer', 2_000_00),
  ];
  const result = calculate(bookings);

  it('R-EUR-08: income, expense, profit, Entnahmen and Einlagen are those of the reference', () => {
    expect(result.totals).toEqual({
      incomeCents: 18_940_00,
      expenseCents: 3_344_43,
      profitCents: 15_595_57,
      withdrawalsCents: 12_600_00,
      depositsCents: 1_150_00,
    });
  });

  it('R-EUR-08: the single lines, software and hosting together on line 50', () => {
    const values = Object.fromEntries(
      [12, 29, 43, 45, 49, 50, 51, 54, 60, 23, 75, 76, 77, 97, 106, 107].map((lineNo) => [
        lineNo,
        line(result, lineNo).valueCents,
      ]),
    );
    expect(values).toEqual({
      12: 18_940_00,
      29: 1_150_00,
      43: 239_88,
      45: 390_00,
      49: 226_90,
      50: 548_40,
      51: 318_45,
      54: 412_00,
      60: 58_80,
      23: 18_940_00,
      75: 3_344_43,
      76: 18_940_00,
      77: 3_344_43,
      97: 15_595_57,
      106: 12_600_00,
      107: 1_150_00,
    });
    expect(line(result, 12).bookingCount).toBe(71);
    expect(line(result, 50).bookingCount).toBe(25);
    expect(line(result, 50).shares.map((share) => [share.categoryId, share.valueCents])).toEqual([
      ['hosting', 405_60],
      ['software', 142_80],
    ]);
  });

  it('R-EUR-08: the ELSTER rows are the lines with a value, in the order of the form', () => {
    expect(result.elster.map((row) => [row.lineNo, row.kennzahl, row.valueCents])).toEqual([
      [12, '111', 18_940_00],
      [29, '110', 1_150_00],
      [43, '280', 239_88],
      [45, '281', 390_00],
      [49, '223', 226_90],
      [50, '228', 548_40],
      [51, '229', 318_45],
      [54, '224', 412_00],
      [60, '183', 58_80],
      [106, '122', 12_600_00],
      [107, '123', 1_150_00],
    ]);
  });

  it('R-EUR-08: nothing is counted twice or not at all', () => {
    expectDrillDownAddsUp(result);
    expectReconciled(result);
    expect(result.reconciliation.neutralCents).toBe(0);
    expect(result.unassigned.bookingCount).toBe(0);
    const flows = bookings.reduce((sum, item) => sum + item.amountCents + item.privateCents, 0);
    expect(result.reconciliation.cashFlowCents).toBe(flows);
  });

  it('R-EUR-08: a "thereof" value is shown and not summed', () => {
    const withOther = calculate([
      ...bookings,
      direct('otherIncome', 12_34),
      invoicePayment(1_000_00, false),
    ]);
    expect(line(withOther, 13).valueCents).toBe(1_012_34);
    expect(line(withOther, 12).valueCents).toBe(18_940_00 + 1_012_34);
    expect(withOther.totals.incomeCents).toBe(18_940_00 + 1_012_34);
    expect(withOther.elster.find((row) => row.lineNo === 13)?.valueCents).toBe(1_012_34);
    expectDrillDownAddsUp(withOther);
  });

  it('R-EUR-08: a low-value asset lands on line 36', () => {
    const withGwg = calculate([...bookings, expense('gwg', 799_00)]);
    expect(line(withGwg, 36).valueCents).toBe(799_00);
    expect(withGwg.totals.expenseCents).toBe(3_344_43 + 799_00);
    expect(withGwg.totals.profitCents).toBe(15_595_57 - 799_00);
  });
});

describe('income (R-EUR-03, R-KU-10)', () => {
  it('R-EUR-03: invoice payments go to line 12; not taxable in Germany also to line 13', () => {
    const result = calculate([invoicePayment(100_00), invoicePayment(50_00, false)]);
    expect(line(result, 12).valueCents).toBe(150_00);
    expect(line(result, 13).valueCents).toBe(50_00);
    expect(line(result, 13).kind).toBe('memo');
    expect(result.totals.incomeCents).toBe(150_00);
  });

  it('R-EUR-03: a refund paid back on a correction lowers line 12 (and 13)', () => {
    const result = calculate([
      invoicePayment(100_00, false),
      booking({ origin: 'correction', amountCents: -30_00, taxableDomestic: false }),
    ]);
    expect(line(result, 12).valueCents).toBe(70_00);
    expect(line(result, 13).valueCents).toBe(70_00);
  });

  it('R-EUR-03: a category with a "thereof" position reports it in addition', () => {
    const result = calculate([direct('otherIncome', 4_99)]);
    expect(line(result, 12).valueCents).toBe(4_99);
    expect(line(result, 13).valueCents).toBe(4_99);
  });
});

describe('expenses and private shares (R-EUR-09, R-BEL-07, R-BEL-10)', () => {
  it('R-EUR-09: the private share of an item paid from the business account is an Entnahme', () => {
    const result = calculate([expense('phone', 30_00, { privateCents: -10_00 })]);
    expect(line(result, 43).valueCents).toBe(30_00);
    expect(line(result, 106).valueCents).toBe(10_00);
    expect(result.totals.profitCents).toBe(-30_00);
    expectReconciled(result);
  });

  it('R-BEL-07: paid with private money the business part is an Einlage, the private share nothing', () => {
    const result = calculate([
      expense('phone', 30_00, { privateCents: -10_00, paidPrivately: true }),
    ]);
    expect(line(result, 43).valueCents).toBe(30_00);
    expect(line(result, 107).valueCents).toBe(30_00);
    expect(line(result, 106).valueCents).toBe(0);
    expect(result.reconciliation.privateUseCents).toBe(-10_00);
    expectReconciled(result);
    expectDrillDownAddsUp(result);
  });

  it('R-EUR-04: Entnahmen and Einlagen are always lines of the report, also with 0', () => {
    const result = calculate([]);
    expect(line(result, 106).valueCents).toBe(0);
    expect(line(result, 107).valueCents).toBe(0);
    expect(result.totals).toEqual({
      incomeCents: 0,
      expenseCents: 0,
      profitCents: 0,
      withdrawalsCents: 0,
      depositsCents: 0,
    });
  });

  it('R-EUR-04: a loss is a negative profit', () => {
    const result = calculate([invoicePayment(100_00), expense('services', 1_334_56)]);
    expect(result.totals.profitCents).toBe(-1_234_56);
    expect(line(result, 97).valueCents).toBe(-1_234_56);
  });

  it('R-EUR-05: neutral bookings count nowhere', () => {
    const result = calculate([direct('transfer', -500_00)]);
    expect(result.totals.incomeCents + result.totals.expenseCents).toBe(0);
    expect(result.reconciliation.neutralCents).toBe(-500_00);
    expect(result.entries).toEqual([]);
  });
});

describe('refunds (R-EUR-11)', () => {
  it('R-EUR-11: in the year of the expense a refund lowers its category', () => {
    const result = calculate([expense('software', 100_00), expense('software', -40_00)]);
    expect(line(result, 50).valueCents).toBe(60_00);
    expect(line(result, 12).valueCents).toBe(0);
  });

  it('R-EUR-11: for an expense of an earlier year a refund is income (and "thereof")', () => {
    const result = calculate([expense('software', -40_00, { refundOfEarlierYear: true })]);
    expect(line(result, 50).valueCents).toBe(0);
    expect(line(result, 12).valueCents).toBe(40_00);
    expect(line(result, 13).valueCents).toBe(40_00);
    expectReconciled(result);
  });
});

describe('limited deductions (R-EUR-10)', () => {
  it('R-EUR-10: hospitality is split 70/30 to the cent, the 30 % outside the sums', () => {
    const result = calculate([expense('hospitality', 100_01), expense('hospitality', 33_33)]);
    const hospitality = line(result, 63);
    expect(hospitality.valueCents + hospitality.nonDeductibleCents).toBe(133_34);
    expect(hospitality.valueCents).toBe(70_01 + 23_33);
    expect(hospitality.nonDeductibleCents).toBe(30_00 + 10_00);
    expect(hospitality.nonDeductibleKennzahl).toBe('165');
    expect(result.totals.expenseCents).toBe(93_34);
    expect(result.elster.map((row) => [row.kennzahl, row.valueCents])).toEqual([
      ['175', 93_34],
      ['165', 40_00],
    ]);
    expectDrillDownAddsUp(result);
    expectReconciled(result);
  });

  it('R-EUR-10: gifts above 50 € per recipient and year are not deductible', () => {
    const bookings = [
      expense('gifts', 30_00, { giftRecipient: 'Tischlerei Holzwerk' }),
      expense('gifts', 25_00, { giftRecipient: ' tischlerei  holzwerk ' }),
      expense('gifts', 50_00, { giftRecipient: 'Bäckerei Sonnenkorn' }),
      expense('gifts', 10_00),
    ];
    const result = calculate(bookings);
    const gifts = line(result, 62);
    expect(gifts.valueCents).toBe(50_00);
    // 55 € above the limit; the 10 € without a recipient count as not deductible (R-EUR-10).
    expect(gifts.nonDeductibleCents).toBe(55_00 + 10_00);
    expect(gifts.nonDeductibleKennzahl).toBe('164');
    expect(result.giftsWithoutRecipient).toBe(1);
  });

  it('R-EUR-03: the payment of an invoice that sold a fixed asset goes to line 19, not line 12', () => {
    // An old notebook sold for 400 € with an invoice.
    const result = calculate([
      booking({
        origin: 'invoice',
        amountCents: 400_00,
        taxableDomestic: true,
        fixedAssetSale: true,
      }),
      invoicePayment(1000_00),
    ]);
    expect(line(result, 19).valueCents).toBe(400_00);
    expect(line(result, 12).valueCents).toBe(1000_00);
    expect(line(result, 13).valueCents).toBe(0);
    expect(result.totals.incomeCents).toBe(1400_00);
    expectDrillDownAddsUp(result);
    expectReconciled(result);
  });

  it('R-EUR-10: a gift without a recipient is not deductible – the limit cannot be checked', () => {
    const result = calculate([expense('gifts', 20_00)]);
    const gifts = line(result, 62);
    expect(gifts.valueCents).toBe(0);
    expect(gifts.nonDeductibleCents).toBe(20_00);
    expect(result.totals.expenseCents).toBe(0);
    expect(result.giftsWithoutRecipient).toBe(1);
    expectReconciled(result);
  });

  it('R-EUR-10: the year decides the limit, also when only a quarter is shown', () => {
    const year = [
      expense('gifts', 30_00, { giftRecipient: 'Werft Nord' }),
      expense('gifts', 30_00, { giftRecipient: 'Werft Nord', recognizedOn: '2026-11-02' }),
    ];
    const quarter = calculateEuer({
      schema: schema2026,
      bookings: year.slice(0, 1),
      categories,
      giftTotalsByRecipient: giftTotals(year, categories),
    });
    expect(line(quarter, 62).nonDeductibleCents).toBe(30_00);
  });
});

describe('schema (R-EUR-02)', () => {
  it('R-EUR-02: a category without a line in the schema lands in "unassigned", nowhere else', () => {
    const result = calculate([expense('unknown', 12_00), booking({ amountCents: -3_00 })]);
    expect(result.unassigned).toEqual({
      amountCents: -15_00,
      bookingCount: 2,
      shares: [
        {
          origin: 'receipt',
          categoryId: null,
          categoryName: null,
          valueCents: -3_00,
          nonDeductibleCents: 0,
          bookingCount: 1,
        },
        {
          origin: 'receipt',
          categoryId: 'unknown',
          categoryName: null,
          valueCents: -12_00,
          nonDeductibleCents: 0,
          bookingCount: 1,
        },
      ],
    });
    expect(result.totals.expenseCents).toBe(0);
    expectReconciled(result);
    expectDrillDownAddsUp(result);
  });

  it('R-EUR-02: the lines and codes come from the schema of the year', () => {
    const result = calculate([expense('software', 1_00)]);
    expect(line(result, 50)).toMatchObject({
      kennzahl: '228',
      positionKey: 'euer.ba.edv_laufend',
      section: 'expense',
    });
    expect(result.lines.map((current) => current.lineNo)).toEqual(
      schema2026.lines.map((current) => current.lineNo).toSorted((a, b) => a - b),
    );
  });
});

describe('without money flow (4.2b, R-AFA-02)', () => {
  it('R-AFA-02: a depreciation lands on its position and is not part of the money flow', () => {
    const result = calculate([
      booking({ origin: 'non_cash', positionKey: 'euer.ba.afa_beweglich', amountCents: -250_00 }),
    ]);
    expect(line(result, 33).valueCents).toBe(250_00);
    expect(result.reconciliation.cashFlowCents).toBe(0);
    expect(result.reconciliation.nonCashExpenseCents).toBe(250_00);
    expectReconciled(result);
  });
});

describe('drill-down and reconciliation hold for any mix of bookings', () => {
  // A small deterministic generator (no dependency): the same bookings on every run.
  function random(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return state / 2_147_483_648;
    };
  }

  it('R-EUR-08: Σ entries = line value, Σ lines + exclusions = Σ money flows (500 mixes)', () => {
    const keys = Object.keys(CATEGORIES) as CategoryKey[];
    for (let seed = 1; seed <= 500; seed += 1) {
      const next = random(seed);
      const count = Math.floor(next() * 30);
      const bookings = Array.from({ length: count }, (): EuerBooking => {
        const pick = next();
        const cents = Math.floor(next() * 200_000) - 50_000 || 1;
        if (pick < 0.2) return invoicePayment(cents, next() < 0.8);
        if (pick < 0.25) {
          return booking({ origin: 'correction', amountCents: -Math.abs(cents) });
        }
        if (pick < 0.3) {
          return booking({
            origin: 'non_cash',
            positionKey: 'euer.ba.afa_beweglich',
            amountCents: -Math.abs(cents),
          });
        }
        const category = keys[Math.floor(next() * keys.length)] ?? 'office';
        const share = Math.floor(next() * 3) * 25;
        const privateCents = Math.trunc((cents * share) / 100);
        return booking({
          origin: next() < 0.5 ? 'receipt' : 'direct',
          categoryId: next() < 0.05 ? null : category,
          amountCents: cents - privateCents,
          privateCents,
          paidPrivately: next() < 0.2,
          refundOfEarlierYear: next() < 0.1,
          giftRecipient: next() < 0.7 ? `Empfänger ${String(Math.floor(next() * 3))}` : null,
        });
      });
      const result = calculate(bookings);
      expectDrillDownAddsUp(result);
      expectReconciled(result);
      expect(result.totals.profitCents).toBe(
        result.totals.incomeCents - result.totals.expenseCents,
      );
    }
  });
});
