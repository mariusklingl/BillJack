// Tax status as a time series (R-KU-03, R-GOBD-10). Pure functions: the periods come
// from the caller, nothing is read from a database.

/** What the functions need of a stored entry. Any extra fields are kept. */
export interface TaxPeriodLike {
  /** UUIDv7: of two entries with the same `validFrom`, the larger (= later recorded) ID counts. */
  readonly id: string;
  /** `YYYY-MM-DD` */
  readonly validFrom: string;
}

export type WithValidity<T> = T & {
  /** The day before the next effective entry starts; `null` for the open one and for a replaced entry. */
  readonly validTo: string | null;
  /** A later entry with the same `validFrom` replaced this one (it has no effective days). */
  readonly superseded: boolean;
};

function byRecordOrder(a: TaxPeriodLike, b: TaxPeriodLike): number {
  if (a.validFrom !== b.validFrom) return a.validFrom < b.validFrom ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

/** `2028-01-01` → `2027-12-31`. Input must be a valid `YYYY-MM-DD`. */
export function previousDay(date: string): string {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  const moment = new Date(Date.UTC(year, month - 1, day - 1));
  const iso = moment.toISOString();
  return iso.slice(0, 10);
}

/**
 * The entry that applies on a day (R-KU-03): the one with the latest `validFrom` on or before
 * that day; of two with the same `validFrom` the one recorded later. `null` when none applies yet.
 */
export function taxStatusAt<T extends TaxPeriodLike>(
  periods: readonly T[],
  date: string,
): T | null {
  let winner: T | null = null;
  for (const period of periods) {
    if (period.validFrom > date) continue;
    if (winner === null || byRecordOrder(winner, period) < 0) winner = period;
  }
  return winner;
}

/**
 * Derives `validTo` and `superseded` for every entry. The result is sorted newest first
 * (latest `validFrom`, then latest recorded), like the history the interface shows.
 */
export function withValidity<T extends TaxPeriodLike>(periods: readonly T[]): WithValidity<T>[] {
  const ascending = [...periods].sort(byRecordOrder);
  const result = ascending.map((period, index): WithValidity<T> => {
    const next = ascending[index + 1];
    const superseded = next !== undefined && next.validFrom === period.validFrom;
    if (superseded) return { ...period, validTo: null, superseded: true };
    // The next entry with a later start ends this one the day before.
    const following = ascending
      .slice(index + 1)
      .find((other) => other.validFrom > period.validFrom);
    return {
      ...period,
      validTo: following ? previousDay(following.validFrom) : null,
      superseded: false,
    };
  });
  return result.reverse();
}
