// Dunning (INV-16, INV-18): which level an overdue invoice could get, what the letter
// asks for, and the texts with their placeholders. Pure functions; "today" comes from the caller.
// R-MAHN-01: a fee or interest is only ever what the person entered – nothing here derives one
// from a rate or the law.
import {
  DUNNING_PLACEHOLDER_KEYS,
  PLACEHOLDER_PATTERN,
  type Cents,
  type DunningLevel,
  type DunningPlaceholderKey,
} from '@billjack/contracts';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whole calendar days from the due date to `today` (both `YYYY-MM-DD`); 0 or less while not
 * overdue. Counted on UTC midnights, so month ends, leap days and the turn of the year count as
 * the days they are.
 */
export function daysOverdue(dueDate: string, today: string): number {
  return Math.round(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / DAY_MS,
  );
}

/**
 * The level to suggest (R-MAHN-01): the next level after the last letter – without any letter the
 * first one, the reminder – once its days after the due date have passed. A higher level is only
 * suggested after the one before it was created, so no letter claims an earlier reminder that was
 * never written, and only after the payment deadline the last letter set has passed – a letter
 * that says "please pay by the 20th" is not followed by the next one on the 15th. `null`: nothing
 * to do yet (not overdue long enough, the deadline of the last letter still runs, or the last
 * letter is already the highest level). The person may still choose another level on purpose.
 * Never sends, never writes.
 */
export function suggestDunningLevel(
  levels: readonly Pick<DunningLevel, 'level' | 'daysAfterDue'>[],
  overdueDays: number,
  lastLevel: number | null,
  /** The payment deadline of the last letter has not passed yet (the deadline day counts). */
  lastDeadlineRuns = false,
): number | null {
  if (lastDeadlineRuns) return null;
  let next: Pick<DunningLevel, 'level' | 'daysAfterDue'> | null = null;
  for (const entry of levels) {
    if (entry.level > (lastLevel ?? 0) && (next === null || entry.level < next.level)) {
      next = entry;
    }
  }
  return next !== null && next.daysAfterDue <= overdueDays ? next.level : null;
}

/** What the letter asks for: open + the entered fee + the entered interest (R-MAHN-01). */
export function dunningTotal(input: {
  readonly openCents: Cents;
  readonly feeCents: Cents;
  readonly interestCents: Cents;
}): Cents {
  return input.openCents + input.feeCents + input.interestCents;
}

const KNOWN: ReadonlySet<string> = new Set(DUNNING_PLACEHOLDER_KEYS);
const isKnown = (key: string): key is DunningPlaceholderKey => KNOWN.has(key);

export type DunningPlaceholderValues = Partial<Record<DunningPlaceholderKey, string | null>>;

/** Keys in the text that dunning texts do not know, in order of first appearance. */
export function unknownDunningPlaceholders(text: string): string[] {
  const unknown = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER_PATTERN)) {
    const key = match[1];
    if (key !== undefined && !isKnown(key)) unknown.add(key);
  }
  return [...unknown];
}

/**
 * Replaces every known `{{key}}` by its value in one pass – a value is inserted as plain text and
 * never evaluated again (docs/security.md §6). Unknown keys stay visible; a known key without
 * a value becomes an empty text.
 */
export function resolveDunningText(text: string, values: DunningPlaceholderValues): string {
  return text.replace(PLACEHOLDER_PATTERN, (whole: string, key: string) =>
    isKnown(key) ? (values[key] ?? '') : whole,
  );
}
