// The EÜR as a pure function (RPT-01, RPT-02): bookings (what the allocations of a period add up
// to, by category, `recognizedOn` decides the period – R-EUR-01) and the form schema of the year
// → the value of every line, each with the bookings it comes from. Nothing is guessed: a
// category without a line in the schema lands in "unassigned" and blocks closing the year.
import type {
  CategoryDirection,
  ElsterRow,
  EuerEntry,
  EuerLine,
  EuerLineResult,
  EuerOrigin,
  EuerReconciliation,
  EuerSchemaFile,
  EuerShare,
  EuerTotals,
} from '@billjack/contracts';
import { allocateCents } from '../../money/money.ts';

/** The internal positions the calculation itself needs (R-EUR-02 keeps them stable). */
export const EUER_POSITIONS = {
  smallBusinessIncome: 'euer.be.ku',
  notTaxableMemo: 'euer.be.ku_nicht_steuerbar',
  fixedAssetDisposal: 'euer.be.anlagenabgang',
  hospitality: 'euer.ba.bewirtung',
  gifts: 'euer.ba.geschenke',
  withdrawals: 'euer.privat.entnahmen',
  deposits: 'euer.privat.einlagen',
  sumIncome: 'euer.sum.be',
  sumExpense: 'euer.sum.ba',
  profit: 'euer.sum.gewinn',
} as const;

/**
 * The code of the column "nicht abziehbar" of the lines that have one (Anlage EÜR 2025, taken
 * over for 2026). CONTRACT-GAP: the schema files carry only the code of the deductible column;
 * when a form changes these codes, this table must follow (or the schema gets a field for it).
 */
export const NON_DEDUCTIBLE_KENNZAHL: Readonly<Record<string, string>> = {
  'euer.ba.geschenke': '164',
  'euer.ba.bewirtung': '165',
  'euer.ba.arbeitszimmer': '162',
  'euer.ba.beschraenkt': '168',
};

/** R-EUR-10: hospitality is deductible to 70 %. */
export const HOSPITALITY_DEDUCTIBLE_PCT = 70;
/** R-EUR-10: gifts are deductible up to 50 € per recipient and year (gross for small businesses). */
export const GIFT_LIMIT_CENTS = 50_00;

export interface EuerBooking {
  /** Stable within a calculation: the allocation, plus the item for split receipts. */
  readonly bookingId: string;
  readonly allocationId: string | null;
  readonly transactionId: string | null;
  readonly recognizedOn: string;
  readonly tenDayRule: boolean;
  readonly origin: EuerOrigin;
  readonly categoryId: string | null;
  /** Only for `non_cash` bookings (4.2b): the position they land on. */
  readonly positionKey: string | null;
  /**
   * Signed money flow of the business part (+ in, − out). For `non_cash` bookings the signed
   * effect: − an expense (depreciation), + an income.
   */
  readonly amountCents: number;
  /** Signed money flow of the private share of a receipt item (R-BEL-10); 0 otherwise. */
  readonly privateCents: number;
  /** The money ran over the account "Privat bezahlt" (R-BEL-07). */
  readonly paidPrivately: boolean;
  /** Invoices and corrections: taxable in Germany (R-KU-10); `null` otherwise. */
  readonly taxableDomestic: boolean | null;
  /** R-EUR-11: a refund of an expense that was paid in an earlier year. */
  readonly refundOfEarlierYear: boolean;
  /** Gifts: the recipient as entered on the receipt item (R-EUR-10); `null` if missing. */
  readonly giftRecipient: string | null;
  /**
   * Invoices and corrections: the invoice sold a fixed asset (R-EUR-03) – the payment goes to
   * `euer.be.anlagenabgang`, not to `euer.be.ku`. Default `false`.
   */
  readonly fixedAssetSale?: boolean;
}

export interface EuerCategory {
  readonly id: string;
  readonly direction: CategoryDirection;
  readonly euerPosition: string | null;
  readonly euerPositionMemo: string | null;
}

export interface EuerCalculationInput {
  readonly schema: EuerSchemaFile;
  readonly bookings: readonly EuerBooking[];
  readonly categories: readonly EuerCategory[];
  /**
   * Gifts per recipient (`giftRecipientKey`) over the whole tax year. Needed when `bookings`
   * cover only a quarter or a month; default: the sums of `bookings`.
   */
  readonly giftTotalsByRecipient?: ReadonlyMap<string, number>;
}

export interface EuerCalculation {
  readonly lines: EuerLineResult[];
  readonly unassigned: { amountCents: number; bookingCount: number; shares: EuerShare[] };
  readonly totals: EuerTotals;
  readonly reconciliation: EuerReconciliation;
  readonly elster: ElsterRow[];
  /** What each booking adds to each line; `lineNo: null` = unassigned. */
  readonly entries: EuerEntry[];
  /** Gifts on bookings without a recipient – they cannot be checked against the limit. */
  readonly giftsWithoutRecipient: number;
}

/** The key gifts are summed by: the recipient without case and extra spaces. */
export function giftRecipientKey(recipient: string): string {
  return recipient.trim().replace(/\s+/g, ' ').toLocaleLowerCase('de-DE');
}

interface LineAccumulator {
  valueCents: number;
  nonDeductibleCents: number;
  readonly entries: Map<string, EuerEntry>;
  readonly shares: Map<string, EuerShare>;
}

const emptyAccumulator = (): LineAccumulator => ({
  valueCents: 0,
  nonDeductibleCents: 0,
  entries: new Map(),
  shares: new Map(),
});

function addTo(
  accumulator: LineAccumulator,
  lineNo: number | null,
  booking: EuerBooking,
  valueCents: number,
  nonDeductibleCents = 0,
): void {
  if (valueCents === 0 && nonDeductibleCents === 0) return;
  accumulator.valueCents += valueCents;
  accumulator.nonDeductibleCents += nonDeductibleCents;
  const entry = accumulator.entries.get(booking.bookingId);
  accumulator.entries.set(booking.bookingId, {
    bookingId: booking.bookingId,
    lineNo,
    allocationId: booking.allocationId,
    transactionId: booking.transactionId,
    recognizedOn: booking.recognizedOn,
    tenDayRule: booking.tenDayRule,
    origin: booking.origin,
    categoryId: booking.categoryId,
    valueCents: (entry?.valueCents ?? 0) + valueCents,
    nonDeductibleCents: (entry?.nonDeductibleCents ?? 0) + nonDeductibleCents,
  });
  const shareKey = `${booking.origin}|${booking.categoryId ?? ''}`;
  const share = accumulator.shares.get(shareKey);
  accumulator.shares.set(shareKey, {
    origin: booking.origin,
    categoryId: booking.categoryId,
    categoryName: null,
    valueCents: (share?.valueCents ?? 0) + valueCents,
    nonDeductibleCents: (share?.nonDeductibleCents ?? 0) + nonDeductibleCents,
    bookingCount: (share?.bookingCount ?? 0) + (entry ? 0 : 1),
  });
}

const sharesOf = (accumulator: LineAccumulator): EuerShare[] =>
  [...accumulator.shares.values()]
    .filter((share) => share.valueCents !== 0 || share.nonDeductibleCents !== 0)
    .sort((a, b) =>
      a.origin === b.origin
        ? (a.categoryId ?? '').localeCompare(b.categoryId ?? '')
        : a.origin.localeCompare(b.origin),
    );

function requireLine(lines: ReadonlyMap<string, EuerLine>, positionKey: string): EuerLine {
  const line = lines.get(positionKey);
  if (!line) throw new Error(`The EÜR schema has no line for ${positionKey}`);
  return line;
}

/** Sum of the gifts per recipient (expense positive), for the 50-euro limit (R-EUR-10). */
export function giftTotals(
  bookings: readonly EuerBooking[],
  categories: readonly EuerCategory[],
): Map<string, number> {
  const giftCategories = new Set(
    categories
      .filter((category) => category.euerPosition === EUER_POSITIONS.gifts)
      .map((category) => category.id),
  );
  const totals = new Map<string, number>();
  for (const booking of bookings) {
    if (booking.origin === 'non_cash' || booking.giftRecipient === null) continue;
    if (booking.categoryId === null || !giftCategories.has(booking.categoryId)) continue;
    const key = giftRecipientKey(booking.giftRecipient);
    totals.set(key, (totals.get(key) ?? 0) - booking.amountCents);
  }
  return totals;
}

/**
 * Computes the EÜR of the bookings with the schema of a year.
 *
 * - Invoices → `euer.be.ku`; not taxable in Germany additionally the "thereof" line
 *   (R-EUR-03); refunds on corrections lower it. An invoice that sold a fixed asset →
 *   `euer.be.anlagenabgang` (R-EUR-03), without the "thereof" line.
 * - Receipts and direct bookings → the position of their category (R-EUR-03); expenses gross,
 *   no input tax (R-BEL-04); a category's "thereof" position is reported in addition.
 * - A refund of an expense from an earlier year is income (R-EUR-11, `euer.be.ku` + "thereof").
 * - The private share of an item paid with business money is an Entnahme (R-EUR-09); what was
 *   paid with private money ("Privat bezahlt") is an Einlage (R-BEL-07).
 * - Hospitality 70/30, gifts over 50 € per recipient not deductible (R-EUR-10).
 * - Neutral categories count nowhere (R-EUR-05); sums follow the formulas of the schema (R-EUR-04).
 */
export function calculateEuer(input: EuerCalculationInput): EuerCalculation {
  const { schema } = input;
  const byPosition = new Map<string, EuerLine>();
  for (const line of schema.lines) {
    if (line.positionKey !== null) byPosition.set(line.positionKey, line);
  }
  const income = requireLine(byPosition, EUER_POSITIONS.smallBusinessIncome);
  const notTaxable = requireLine(byPosition, EUER_POSITIONS.notTaxableMemo);
  const withdrawals = requireLine(byPosition, EUER_POSITIONS.withdrawals);
  const deposits = requireLine(byPosition, EUER_POSITIONS.deposits);
  const categories = new Map(input.categories.map((category) => [category.id, category]));
  const gifts = input.giftTotalsByRecipient ?? giftTotals(input.bookings, input.categories);

  const accumulators = new Map<number, LineAccumulator>();
  const at = (lineNo: number): LineAccumulator => {
    const found = accumulators.get(lineNo);
    if (found) return found;
    const created = emptyAccumulator();
    accumulators.set(lineNo, created);
    return created;
  };
  const unassigned = emptyAccumulator();
  const reconciliation: EuerReconciliation = {
    cashFlowCents: 0,
    incomeCents: 0,
    expenseCents: 0,
    withdrawalFlowCents: 0,
    depositFlowCents: 0,
    neutralCents: 0,
    privateUseCents: 0,
    unassignedCents: 0,
    nonCashExpenseCents: 0,
    nonCashIncomeCents: 0,
  };
  let giftsWithoutRecipient = 0;

  const toUnassigned = (booking: EuerBooking, amountCents: number) => {
    addTo(unassigned, null, booking, amountCents);
    reconciliation.unassignedCents += amountCents;
  };

  /** A business amount on a value line of the income or expense section. */
  const toLine = (booking: EuerBooking, line: EuerLine, amountCents: number) => {
    if (line.section === 'income') {
      addTo(at(line.lineNo), line.lineNo, booking, amountCents);
      reconciliation.incomeCents += amountCents;
      return;
    }
    const value = -amountCents;
    let nonDeductible = 0;
    if (line.positionKey === EUER_POSITIONS.hospitality) {
      const [, rest] = allocateCents(value, [
        HOSPITALITY_DEDUCTIBLE_PCT,
        100 - HOSPITALITY_DEDUCTIBLE_PCT,
      ]);
      nonDeductible = rest ?? 0;
    } else if (line.positionKey === EUER_POSITIONS.gifts) {
      if (booking.giftRecipient === null) {
        // R-EUR-10: the recipient must be recorded (§ 4 Abs. 7 EStG) –
        // without one the limit cannot be checked, so the gift is not deductible.
        giftsWithoutRecipient += 1;
        nonDeductible = value;
      } else if ((gifts.get(giftRecipientKey(booking.giftRecipient)) ?? 0) > GIFT_LIMIT_CENTS) {
        nonDeductible = value;
      }
    }
    addTo(at(line.lineNo), line.lineNo, booking, value - nonDeductible, nonDeductible);
    reconciliation.expenseCents += value;
  };

  /** The "thereof" line next to an income (R-EUR-03); never summed. */
  const toMemo = (booking: EuerBooking, positionKey: string | null, amountCents: number) => {
    if (positionKey === null) return;
    const line = byPosition.get(positionKey);
    if (!line || line.kind !== 'memo') return;
    addTo(at(line.lineNo), line.lineNo, booking, amountCents);
  };

  /** Entnahme (flow > 0 out of the business) or Einlage (flow < 0), on top of the money flow. */
  const privateMoney = (booking: EuerBooking, intoBusinessCents: number) => {
    if (intoBusinessCents > 0)
      addTo(at(deposits.lineNo), deposits.lineNo, booking, intoBusinessCents);
    if (intoBusinessCents < 0) {
      addTo(at(withdrawals.lineNo), withdrawals.lineNo, booking, -intoBusinessCents);
    }
  };

  for (const booking of input.bookings) {
    if (booking.origin === 'non_cash') {
      if (booking.amountCents < 0) reconciliation.nonCashExpenseCents += -booking.amountCents;
      else reconciliation.nonCashIncomeCents += booking.amountCents;
      const line = booking.positionKey === null ? undefined : byPosition.get(booking.positionKey);
      if (
        !line ||
        line.kind !== 'value' ||
        (line.section !== 'income' && line.section !== 'expense')
      ) {
        toUnassigned(booking, booking.amountCents);
      } else {
        toLine(booking, line, booking.amountCents);
      }
      continue;
    }

    reconciliation.cashFlowCents += booking.amountCents + booking.privateCents;

    if (booking.origin === 'invoice' || booking.origin === 'correction') {
      if (booking.fixedAssetSale === true) {
        const disposal = byPosition.get(EUER_POSITIONS.fixedAssetDisposal);
        if (disposal?.kind === 'value' && disposal.section === 'income') {
          toLine(booking, disposal, booking.amountCents);
        } else {
          toUnassigned(booking, booking.amountCents);
        }
        if (booking.paidPrivately) privateMoney(booking, -booking.amountCents);
        continue;
      }
      toLine(booking, income, booking.amountCents);
      if (booking.taxableDomestic === false) {
        addTo(at(notTaxable.lineNo), notTaxable.lineNo, booking, booking.amountCents);
      }
      // Paid into the account "Privat bezahlt": the income went into private money.
      if (booking.paidPrivately) privateMoney(booking, -booking.amountCents);
      continue;
    }

    const category = booking.categoryId === null ? undefined : categories.get(booking.categoryId);
    const cash = booking.amountCents + booking.privateCents;
    if (category?.direction === 'neutral') {
      reconciliation.neutralCents += cash;
      continue;
    }
    if (category?.direction === 'private_withdrawal' || category?.direction === 'private_deposit') {
      if (booking.paidPrivately) {
        reconciliation.privateUseCents += cash;
      } else if (category.direction === 'private_withdrawal') {
        addTo(at(withdrawals.lineNo), withdrawals.lineNo, booking, -cash);
        reconciliation.withdrawalFlowCents += -cash;
      } else {
        addTo(at(deposits.lineNo), deposits.lineNo, booking, cash);
        reconciliation.depositFlowCents += cash;
      }
      continue;
    }

    // Business part.
    const line =
      category?.euerPosition === null || category === undefined
        ? undefined
        : byPosition.get(category.euerPosition);
    const fits =
      line !== undefined &&
      line.kind === 'value' &&
      ((category?.direction === 'income' && line.section === 'income') ||
        (category?.direction === 'expense' && line.section === 'expense'));
    if (!fits || line === undefined || category === undefined) {
      toUnassigned(booking, booking.amountCents);
    } else if (
      category.direction === 'expense' &&
      booking.refundOfEarlierYear &&
      booking.amountCents > 0
    ) {
      // R-EUR-11: money back for an expense of an earlier year is income now.
      toLine(booking, income, booking.amountCents);
      addTo(at(notTaxable.lineNo), notTaxable.lineNo, booking, booking.amountCents);
    } else {
      toLine(booking, line, booking.amountCents);
      if (category.direction === 'income')
        toMemo(booking, category.euerPositionMemo, booking.amountCents);
    }

    // Private share of the item (R-EUR-09): with business money an Entnahme, with private money
    // nothing at all.
    if (booking.privateCents !== 0) {
      if (booking.paidPrivately) {
        reconciliation.privateUseCents += booking.privateCents;
      } else {
        addTo(at(withdrawals.lineNo), withdrawals.lineNo, booking, -booking.privateCents);
        reconciliation.withdrawalFlowCents += -booking.privateCents;
      }
    }
    // Paid with private money (R-BEL-07): the business part is an Einlage.
    if (booking.paidPrivately) privateMoney(booking, -booking.amountCents);
  }

  // Sum lines by the formula of the schema (R-EUR-04), resolved in any order.
  const lineByNo = new Map(schema.lines.map((line) => [line.lineNo, line]));
  const sums = new Map<number, number>();
  const valueOf = (lineNo: number, seen: ReadonlySet<number>): number => {
    const line = lineByNo.get(lineNo);
    if (!line) throw new Error(`Unknown EÜR line ${String(lineNo)}`);
    if (line.kind !== 'sum') return accumulators.get(lineNo)?.valueCents ?? 0;
    const known = sums.get(lineNo);
    if (known !== undefined) return known;
    if (seen.has(lineNo)) throw new Error(`The EÜR schema sums line ${String(lineNo)} in a circle`);
    const next = new Set(seen).add(lineNo);
    const total = (line.sumOf ?? []).reduce(
      (sum, part) => sum + (part.sign === '+' ? 1 : -1) * valueOf(part.lineNo, next),
      0,
    );
    sums.set(lineNo, total);
    return total;
  };

  const lines: EuerLineResult[] = schema.lines
    .toSorted((a, b) => a.lineNo - b.lineNo)
    .map((line) => {
      const accumulator = accumulators.get(line.lineNo) ?? emptyAccumulator();
      return {
        lineNo: line.lineNo,
        kennzahl: line.kennzahl,
        label: line.label,
        section: line.section,
        kind: line.kind,
        positionKey: line.positionKey,
        valueCents: valueOf(line.lineNo, new Set()),
        nonDeductibleCents: accumulator.nonDeductibleCents,
        nonDeductibleKennzahl:
          line.positionKey === null ? null : (NON_DEDUCTIBLE_KENNZAHL[line.positionKey] ?? null),
        bookingCount: accumulator.entries.size,
        shares: sharesOf(accumulator),
      };
    });

  const valueAt = (positionKey: string): number =>
    valueOf(requireLine(byPosition, positionKey).lineNo, new Set());
  const totals: EuerTotals = {
    incomeCents: valueAt(EUER_POSITIONS.sumIncome),
    expenseCents: valueAt(EUER_POSITIONS.sumExpense),
    profitCents: valueAt(EUER_POSITIONS.profit),
    withdrawalsCents: valueAt(EUER_POSITIONS.withdrawals),
    depositsCents: valueAt(EUER_POSITIONS.deposits),
  };

  const entries: EuerEntry[] = [
    ...[...accumulators.entries()]
      .toSorted(([a], [b]) => a - b)
      .flatMap(([, accumulator]) => [...accumulator.entries.values()]),
    ...unassigned.entries.values(),
  ];

  return {
    lines,
    unassigned: {
      amountCents: unassigned.valueCents,
      bookingCount: unassigned.entries.size,
      shares: sharesOf(unassigned),
    },
    totals,
    reconciliation,
    elster: elsterRows(lines),
    entries,
    giftsWithoutRecipient,
  };
}

/**
 * The values to type into ELSTER in the order of the form (RPT-05): income, expense (the
 * non-deductible part with its own code next to the deductible one), Entnahmen and Einlagen.
 * Sum lines are left out – ELSTER computes them; only values ≠ 0.
 */
export function elsterRows(lines: readonly EuerLineResult[]): ElsterRow[] {
  const rows: ElsterRow[] = [];
  for (const line of lines.toSorted((a, b) => a.lineNo - b.lineNo)) {
    if (line.kind === 'sum') continue;
    if (line.section !== 'income' && line.section !== 'expense' && line.section !== 'private') {
      continue;
    }
    if (line.valueCents !== 0) {
      rows.push({
        section: line.section,
        lineNo: line.lineNo,
        kennzahl: line.kennzahl,
        label: line.label,
        valueCents: line.valueCents,
      });
    }
    if (line.nonDeductibleCents !== 0) {
      rows.push({
        section: line.section,
        lineNo: line.lineNo,
        kennzahl: line.nonDeductibleKennzahl,
        label: `${line.label} – nicht abziehbar`,
        valueCents: line.nonDeductibleCents,
      });
    }
  }
  return rows;
}
