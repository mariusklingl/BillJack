// The depreciation schedule of a fixed asset (R-AFA-02, R-AFA-03): linear and by month from the
// month of acquisition (§ 7 Abs. 1 EStG), or in
// full in the year of acquisition (low-value asset § 6 Abs. 2 EStG; computer hardware and
// software with a useful life of one year, BMF 22.02.2022). Pure integer arithmetic in cents:
// every year but the last gets `basis × months ÷ useful life`, cut to whole cents; the last year
// of the useful life gets the rest – so the parts always add up to the basis, to the cent.
// A disposal ends the schedule with the month of disposal; what is not written off by then is
// the residual book value (an expense of the disposal day, R-AFA-03).
import type { AssetMethod } from '@billjack/contracts';

export interface DepreciationScheduleInput {
  /** What is written off: acquisition costs less the private share, in cents (≥ 0). */
  readonly basisCents: number;
  /** Day of acquisition, `YYYY-MM-DD`. */
  readonly acquiredOn: string;
  readonly method: AssetMethod;
  /** Months of useful life; needed for `linear`, ignored otherwise. */
  readonly usefulLifeMonths: number | null;
  /** Day of disposal, `YYYY-MM-DD`, not before the acquisition. */
  readonly disposedOn?: string | null;
}

export interface DepreciationYear {
  readonly taxYear: number;
  /** Months of use in the year (the month of acquisition and of disposal count in full). */
  readonly months: number;
  /** Depreciation of the year, positive cents. */
  readonly amountCents: number;
  /** Book value at the end of the year (after its depreciation, before a disposal). */
  readonly bookValueEndCents: number;
}

export interface DepreciationSchedule {
  readonly years: readonly DepreciationYear[];
  /** Sum of `years` – equals the basis unless a disposal cut the schedule short. */
  readonly totalCents: number;
  /** Book value written off at the disposal (0 without a disposal or when fully written off). */
  readonly residualCents: number;
}

/** Month number since year 0: January 2026 → 2026 × 12. */
function monthIndex(day: string): number {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  return year * 12 + (month - 1);
}

const yearOfIndex = (index: number): number => Math.floor(index / 12);

/** `basis × part ÷ whole`, cut to whole cents (all values are non-negative integers). */
function share(basis: number, part: number, whole: number): number {
  return Number((BigInt(basis) * BigInt(part)) / BigInt(whole));
}

function assertInput(input: DepreciationScheduleInput): void {
  if (!Number.isSafeInteger(input.basisCents) || input.basisCents < 0) {
    throw new RangeError('basisCents must be a non-negative integer');
  }
  const disposedOn = input.disposedOn ?? null;
  if (disposedOn !== null && disposedOn < input.acquiredOn) {
    throw new RangeError('disposedOn must not be before acquiredOn');
  }
  if (
    input.method === 'linear' &&
    (input.usefulLifeMonths === null ||
      !Number.isInteger(input.usefulLifeMonths) ||
      input.usefulLifeMonths < 1)
  ) {
    throw new RangeError('usefulLifeMonths must be a positive integer for linear');
  }
}

/**
 * R-AFA-02: the depreciation per year. A `linear` schedule runs `usefulLifeMonths` months from
 * the month of acquisition; `gwg` and `one_year_digital` write the basis off in the year of
 * acquisition. R-AFA-03: a disposal stops it with the month of disposal.
 */
export function depreciationSchedule(input: DepreciationScheduleInput): DepreciationSchedule {
  const disposedOn = input.disposedOn ?? null;
  assertInput(input);
  const basis = input.basisCents;
  const first = monthIndex(input.acquiredOn);
  const acquisitionYear = yearOfIndex(first);

  if (input.method !== 'linear') {
    const lastOfYear = acquisitionYear * 12 + 11;
    const end = disposedOn !== null ? Math.min(monthIndex(disposedOn), lastOfYear) : lastOfYear;
    return {
      years: [
        {
          taxYear: acquisitionYear,
          months: end - first + 1,
          amountCents: basis,
          bookValueEndCents: 0,
        },
      ],
      totalCents: basis,
      residualCents: 0,
    };
  }

  const life = input.usefulLifeMonths ?? 1;
  const planEnd = first + life - 1;
  const disposalMonth = disposedOn !== null ? monthIndex(disposedOn) : null;
  const end = disposalMonth === null ? planEnd : Math.min(planEnd, disposalMonth);
  const planEndYear = yearOfIndex(planEnd);

  const years: DepreciationYear[] = [];
  let written = 0;
  for (let year = acquisitionYear; year <= yearOfIndex(end); year += 1) {
    const from = Math.max(first, year * 12);
    const to = Math.min(end, year * 12 + 11);
    const months = to - from + 1;
    // The last year of the useful life takes the rest (rounding remainder in the last rate).
    const reachesPlanEnd = year === planEndYear && to === planEnd;
    const amount = reachesPlanEnd ? basis - written : share(basis, months, life);
    written += amount;
    years.push({ taxYear: year, months, amountCents: amount, bookValueEndCents: basis - written });
  }
  return {
    years,
    totalCents: written,
    residualCents: disposalMonth !== null && disposalMonth < planEnd ? basis - written : 0,
  };
}

/** The planned depreciation of one year (0 outside the schedule). */
export function depreciationOfYear(schedule: DepreciationSchedule, taxYear: number): number {
  return schedule.years.find((year) => year.taxYear === taxYear)?.amountCents ?? 0;
}
