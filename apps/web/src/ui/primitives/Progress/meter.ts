/** Where a measured value stands against its limit. */
export type MeterState = 'under' | 'near' | 'over';

/** The bar reaches to 120 % of the limit, so that "over" stays visible; the limit sits at 83.3 %. */
const SCALE_NUMERATOR = 6;
const SCALE_DENOMINATOR = 5;

/** Position on the bar in percent (0–100), clamped. A display value, not money. */
export function meterPosition(value: number, limit: number): number {
  if (limit <= 0) return 0;
  const percent = (value * SCALE_DENOMINATOR * 100) / (limit * SCALE_NUMERATOR);
  return Math.min(100, Math.max(0, percent));
}
