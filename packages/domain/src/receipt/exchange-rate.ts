// The rate of a receipt in foreign currency (R-BEL-05): foreign units per 1 EUR, from the
// original amount and the EUR amount booked – the payment, or the estimate entered before it.
// Both amounts are in hundredths (the receipt form takes the original amount with two decimals).
import { divideRoundHalfUp } from '../money/money.ts';

const SCALE = 1_000_000n;

/** `10000` USD hundredths for `9347` EUR cents → `"1.069862"` (six decimals, rounded half up). */
export function foreignRate(originalHundredths: number, eurCents: number): string {
  if (!Number.isSafeInteger(originalHundredths) || originalHundredths <= 0) {
    throw new RangeError('originalHundredths must be a positive safe integer');
  }
  if (!Number.isSafeInteger(eurCents) || eurCents <= 0) {
    throw new RangeError('eurCents must be a positive safe integer');
  }
  const scaled = divideRoundHalfUp(BigInt(originalHundredths) * SCALE, BigInt(eurCents));
  const whole = scaled / SCALE;
  const fraction = (scaled % SCALE).toString().padStart(6, '0');
  return `${whole.toString()}.${fraction}`;
}
