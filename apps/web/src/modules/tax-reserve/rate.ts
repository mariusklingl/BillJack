// The user's rate as she types it ("30", "27,5", "33,33") and as it is shown – in hundredths of a
// percent, integers only (no float on the way).

const RATE_PATTERN = /^(\d{1,3})(?:[,.](\d{1,2}))?$/;

/**
 * "27,5" → 2750. `null` for an empty field, `undefined` for anything else that is not a rate
 * between 0 and 100 with at most two decimals.
 */
export function parseRate(text: string): number | null | undefined {
  const trimmed = text.trim().replace(/\s*%$/, '');
  if (trimmed === '') return null;
  const match = RATE_PATTERN.exec(trimmed);
  if (!match) return undefined;
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? '').padEnd(2, '0'));
  const rateBp = whole * 100 + fraction;
  return rateBp <= 10_000 ? rateBp : undefined;
}

/** 2750 → "27,5": for the input field. */
export function rateInputText(rateBp: number): string {
  const whole = String(Math.trunc(rateBp / 100));
  const fraction = String(rateBp % 100)
    .padStart(2, '0')
    .replace(/0+$/, '');
  return fraction === '' ? whole : `${whole},${fraction}`;
}

/** 2750 → "27,5 %". */
export function formatRate(rateBp: number): string {
  return `${rateInputText(rateBp)}\u00a0%`;
}
