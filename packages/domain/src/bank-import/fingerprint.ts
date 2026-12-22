// Recognizing lines that were imported before (R-BANK-02, R-BANK-03). A bank line has no ID, so a
// line is identified by its content; identical lines are told apart by a running number.

/**
 * The text the SHA-256 is taken over: every value trimmed and in Unicode normal form NFC, each
 * written as its length, a colon and the value – so `a,b` and `ab,` can never give the same text.
 * The hash itself is made by the API module (`node:crypto`).
 */
export function fingerprintInput(columns: readonly string[]): string {
  return columns
    .map((value) => {
      const normalized = value.trim().normalize('NFC');
      return `${normalized.length}:${normalized}`;
    })
    .join('\u001f');
}

/** Identical fingerprints of one file get 1, 2, … in the order of the file (R-BANK-02). */
export function sequenceRows<Row extends { readonly fingerprint: string }>(
  rows: readonly Row[],
): (Row & { readonly seq: number })[] {
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const seq = (seen.get(row.fingerprint) ?? 0) + 1;
    seen.set(row.fingerprint, seq);
    return { ...row, seq };
  });
}

export interface PlannableRow {
  readonly fingerprint: string;
  readonly seq: number;
  readonly bookingDate: string;
  readonly amountCents: number;
}

export interface ImportPlan<Row> {
  /** Not stored yet: their running number is above the number of stored lines. */
  readonly fresh: Row[];
  /** Already stored. */
  readonly existing: Row[];
  /** Booking dates of all rows (new and existing); `null` without rows. */
  readonly period: { readonly from: string; readonly to: string } | null;
  /** Sum of the new incoming amounts. */
  readonly inCents: number;
  /** Sum of the new outgoing amounts, ≤ 0. */
  readonly outCents: number;
}

/**
 * Which lines of a file are new (R-BANK-03). `stored` maps a fingerprint to the number of lines
 * with it already in the account: a line is new when its running number is above that count.
 */
export function planImport<Row extends PlannableRow>(
  rows: readonly Row[],
  stored: ReadonlyMap<string, number>,
): ImportPlan<Row> {
  const fresh: Row[] = [];
  const existing: Row[] = [];
  let inCents = 0;
  let outCents = 0;
  let from: string | null = null;
  let to: string | null = null;
  for (const row of rows) {
    if (from === null || row.bookingDate < from) from = row.bookingDate;
    if (to === null || row.bookingDate > to) to = row.bookingDate;
    if (row.seq > (stored.get(row.fingerprint) ?? 0)) {
      fresh.push(row);
      if (row.amountCents > 0) inCents += row.amountCents;
      else outCents += row.amountCents;
    } else {
      existing.push(row);
    }
  }
  return { fresh, existing, period: from && to ? { from, to } : null, inCents, outCents };
}
