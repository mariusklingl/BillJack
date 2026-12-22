import { z } from 'zod';
import { dateSchema, idSchema, instantSchema, textSchema } from '../common.ts';

// Tax status as a time series (SET-16, R-KU-03, R-GOBD-10; screen SCR-79).
// Entries are only ever added (🔒). The status on a day is the entry with the latest
// `validFrom` on or before that day; of two entries with the same `validFrom` the one recorded
// later counts – that is how a wrong entry is corrected without deleting it.

export const TAX_REGIMES = ['small_business', 'standard'] as const;
export const taxRegimeSchema = z.enum(TAX_REGIMES);
export type TaxRegime = z.infer<typeof taxRegimeSchema>;

/** Kind of income (R-KU-12): trade (Gewerbebetrieb) or freelance (selbständige Arbeit). */
export const INCOME_TYPES = ['trade', 'freelance'] as const;
export const incomeTypeSchema = z.enum(INCOME_TYPES);
export type IncomeType = z.infer<typeof incomeTypeSchema>;

export const taxStatusPeriodSchema = z.object({
  id: idSchema,
  validFrom: dateSchema,
  /** Derived: the day before the next entry starts; `null` for the open one. */
  validTo: dateSchema.nullable(),
  regime: taxRegimeSchema,
  isFoundingYear: z.boolean(),
  incomeType: incomeTypeSchema,
  reason: z.string(),
  /** True when a later entry with the same `validFrom` replaced this one. */
  superseded: z.boolean(),
  createdAt: instantSchema,
  createdByName: z.string().nullable(),
});
export type TaxStatusPeriod = z.infer<typeof taxStatusPeriodSchema>;

/** `GET /settings/tax-status` – newest first. `current` is the status of today. */
export const taxStatusResponseSchema = z.object({
  current: taxStatusPeriodSchema.nullable(),
  periods: z.array(taxStatusPeriodSchema),
});

/**
 * `POST /settings/tax-status` (`manage`). `regime: 'standard'` is refused with
 * `TAX_REGIME_NOT_AVAILABLE` until standard taxation is built.
 */
export const createTaxStatusPeriodRequestSchema = z.object({
  validFrom: dateSchema,
  regime: taxRegimeSchema,
  isFoundingYear: z.boolean(),
  incomeType: incomeTypeSchema,
  /** Why the status changes – shown in the history and required for the record. */
  reason: textSchema(500),
});
