// Hints other modules add to the year-end check: one more line of the check
// list that tells, never blocks. The banking module reports stretches without statements this way;
// `reports` does not import it. A hint is always a hint – whatever a source registers, closing the
// year is not prevented by it (`yearEndCheck` forces `severity: 'hint'`).
//
//   // in the manifest file of the other module:
//   import { registerYearEndHint } from '../reports/public.ts';
//   registerYearEndHint({ name: 'bank.coverage', code: 'bank_coverage', count: (ctx, year) => … });
import type { Ctx } from '../../kernel/index.ts';

/** The lines of the check list other modules may fill: only lines that are hints by nature. */
export const YEAR_END_HINT_CODES = ['bank_coverage', 'asset_refunds'] as const;
export type YearEndHintCode = (typeof YEAR_END_HINT_CODES)[number];

export interface YearEndHintSource {
  /** Unique, `<module>.<what>`. */
  readonly name: string;
  /** The line of the check list the count goes into (`YEAR_END_HINT_CODES`). */
  readonly code: YearEndHintCode;
  /** How many records the hint is about for `year`; 0 = nothing to say. Reading only. */
  count(ctx: Ctx, year: number): Promise<number>;
}

const SOURCES = new Map<string, YearEndHintSource>();

/**
 * Registers a source of year-end hints. Returns the function that removes it again (for tests).
 * A second source with the same name is refused.
 */
export function registerYearEndHint(source: YearEndHintSource): () => void {
  if (SOURCES.has(source.name)) throw new Error(`Year-end hint ${source.name} exists already`);
  SOURCES.set(source.name, source);
  return () => {
    SOURCES.delete(source.name);
  };
}

/** The counts of the registered hints for a year, summed per line of the check list. */
export async function yearEndHintCounts(
  ctx: Ctx,
  year: number,
): Promise<Map<YearEndHintCode, number>> {
  const counts = new Map<YearEndHintCode, number>();
  for (const source of SOURCES.values()) {
    counts.set(source.code, (counts.get(source.code) ?? 0) + (await source.count(ctx, year)));
  }
  return counts;
}
