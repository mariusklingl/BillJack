// Which days of a bank account its statements cover, and where a stretch is missing (R-BANK-07,
// the coverage check). Pure: the periods of the imports and the confirmations "no movements" go in,
// the merged coverage, the gaps and the age of the last covered day come out. Days are
// `YYYY-MM-DD` strings and counted as calendar days – no time zones, no clock inside.
import { addDays } from '../invoice/dates.ts';
import { daysBetween } from '../matching/score.ts';

/** A stretch of days, both ends included. */
export interface DayRange {
  readonly from: string;
  readonly to: string;
}

/** The period of one import (`bank_imports.period_from … period_to`); `null` if it has none. */
export interface CoverageImport {
  readonly from: string | null;
  readonly to: string | null;
  /**
   * The periods of the statements in the file (camt.053 with several statements): they cover the
   * days, not `from … to` as a whole – a stretch between two of them is a gap like any other.
   */
  readonly statementPeriods?: readonly DayRange[] | null;
  /** The import; needed to name it as incomplete. */
  readonly id?: string;
  /** Unreadable lines the import skipped: its period is not covered without a gap (R-BANK-01). */
  readonly rowsInvalid?: number;
}

/** The period of an import that skipped unreadable lines. */
export interface IncompleteImport extends DayRange {
  readonly importId: string;
  readonly rowsInvalid: number;
}

/** A row of the confirmations: a confirmation, or the withdrawal that names it. */
export interface CoverageConfirmationInput extends DayRange {
  readonly id: string;
  readonly kind: 'confirmed' | 'withdrawn';
  /** For `withdrawn`: the confirmation that is taken back. */
  readonly withdrawsId: string | null;
}

export interface CoverageInput {
  readonly imports: readonly CoverageImport[];
  readonly confirmations: readonly CoverageConfirmationInput[];
  /** The day of the reading – from the clock of the caller. */
  readonly today: string;
  /** A stretch of MORE days than this between two covered stretches is a gap. */
  readonly gapDays: number;
  /** The last covered day further back than this many days makes the account stale. */
  readonly staleDays: number;
}

export interface CoverageGapOfDays extends DayRange {
  /** Length in calendar days (both ends included). */
  readonly days: number;
}

export interface ConfirmedRange extends DayRange {
  readonly id: string;
}

export interface CoverageReport {
  /** At least one import with a usable period. Without: no gaps, one "no statement yet". */
  readonly hasImports: boolean;
  /** First day of the first import; `null` without one. */
  readonly firstDay: string | null;
  /** The days the imports cover, merged (overlapping and adjacent periods are one). */
  readonly covered: readonly DayRange[];
  /** The confirmations in force: confirmed and not taken back. */
  readonly confirmed: readonly ConfirmedRange[];
  readonly gaps: readonly CoverageGapOfDays[];
  /** Imports that skipped unreadable lines: covered, but not without a gap – a hint. */
  readonly incomplete: readonly IncompleteImport[];
  /** Last day covered by an import or a confirmation; `null` without an import. */
  readonly lastCoveredDay: string | null;
  /** Days from `lastCoveredDay` to `today` (0 if it lies in the future). */
  readonly daysSinceLastCovered: number | null;
  readonly stale: boolean;
}

/** Sorts and merges stretches that overlap or touch (the next one starts the day after). */
export function mergeRanges(ranges: readonly DayRange[]): DayRange[] {
  const sorted = ranges
    .map((range) =>
      range.from <= range.to
        ? { from: range.from, to: range.to }
        : { from: range.to, to: range.from },
    )
    .toSorted((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : a.to < b.to ? -1 : 1));
  const merged: { from: string; to: string }[] = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (last !== undefined && range.from <= addDays(last.to, 1)) {
      if (range.to > last.to) last.to = range.to;
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

/** The confirmations that are in force: every confirmed row no withdrawal names. */
export function confirmationsInForce(rows: readonly CoverageConfirmationInput[]): ConfirmedRange[] {
  const taken = new Set(
    rows.flatMap((row) =>
      row.kind === 'withdrawn' && row.withdrawsId !== null ? [row.withdrawsId] : [],
    ),
  );
  return rows
    .filter((row) => row.kind === 'confirmed' && !taken.has(row.id))
    .map((row) => ({ id: row.id, from: row.from, to: row.to }));
}

/** R-BANK-07 – see the file header. */
export function findCoverageGaps(input: CoverageInput): CoverageReport {
  const periods: DayRange[] = [];
  const incomplete: IncompleteImport[] = [];
  for (const item of input.imports) {
    if (item.from === null || item.to === null) continue;
    const statements = item.statementPeriods ?? [];
    if (statements.length > 0) periods.push(...statements);
    else periods.push({ from: item.from, to: item.to });
    if ((item.rowsInvalid ?? 0) > 0) {
      incomplete.push({
        importId: item.id ?? '',
        from: item.from,
        to: item.to,
        rowsInvalid: item.rowsInvalid ?? 0,
      });
    }
  }
  incomplete.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  const confirmed = confirmationsInForce(input.confirmations);
  if (periods.length === 0) {
    return {
      hasImports: false,
      firstDay: null,
      covered: [],
      confirmed,
      gaps: [],
      incomplete: [],
      lastCoveredDay: null,
      daysSinceLastCovered: null,
      stale: false,
    };
  }

  const covered = mergeRanges(periods);
  const firstDay = covered[0]?.from ?? '';
  // What was confirmed before the first import is not part of the account's story: clip it.
  const clipped = confirmed.flatMap((range) =>
    range.to < firstDay
      ? []
      : [{ from: range.from < firstDay ? firstDay : range.from, to: range.to }],
  );
  const whole = mergeRanges([...covered, ...clipped]);

  const gaps: CoverageGapOfDays[] = [];
  for (let index = 1; index < whole.length; index += 1) {
    const before = whole[index - 1];
    const after = whole[index];
    if (before === undefined || after === undefined) continue;
    const days = daysBetween(before.to, after.from) - 1;
    if (days > input.gapDays) {
      gaps.push({ from: addDays(before.to, 1), to: addDays(after.from, -1), days });
    }
  }

  const lastCoveredDay = whole.at(-1)?.to ?? firstDay;
  const daysSinceLastCovered = Math.max(0, daysBetween(lastCoveredDay, input.today));
  return {
    hasImports: true,
    firstDay,
    covered,
    confirmed,
    gaps,
    incomplete,
    lastCoveredDay,
    daysSinceLastCovered,
    stale: daysSinceLastCovered > input.staleDays,
  };
}

/**
 * What the coverage says about one tax year (the hint of the year-end check): the gaps that touch
 * the year, the periods of incomplete imports that touch it (R-BANK-01: skipped lines), and – once
 * the year is over – the missing end of the year when the last covered day lies more than
 * `gapDays` before 31 December. Accounts that start after the year, or have no import at all, say
 * nothing.
 */
export function coverageGapsOfYear(
  report: CoverageReport,
  year: number,
  gapDays: number,
  today: string,
): DayRange[] {
  if (!report.hasImports || report.firstDay === null || report.lastCoveredDay === null) return [];
  const start = `${String(year)}-01-01`;
  const end = `${String(year)}-12-31`;
  if (report.firstDay > end) return [];
  const found: DayRange[] = [...report.gaps, ...report.incomplete]
    .filter((range) => range.from <= end && range.to >= start)
    .map((range) => ({ from: range.from, to: range.to }));
  if (today > end && report.lastCoveredDay < end) {
    const missing = daysBetween(report.lastCoveredDay, end);
    if (missing > gapDays) found.push({ from: addDays(report.lastCoveredDay, 1), to: end });
  }
  return found;
}
