import { z } from 'zod';
import { dateSchema, idSchema, instantSchema } from './common.ts';

// Coverage of the bank statements (R-BANK-07): which days of an account its
// imports cover, where a stretch of days is missing, and which stretches a person confirmed as
// "no movements". Routes under `/api/v1/bank/coverage`: reading needs `read` (API token `read`),
// confirming and withdrawing `write` (API token `bank`). A gap is a hint, never a lock.
//
// A confirmation is append-only: taking it back is a row of its own that names the confirmed one
// (`withdrawsId`); nothing is ever changed or deleted.

// The two thresholds (`coverageGapDays`, `staleImportDays`) are workspace settings: see
// `settings/company.ts`.

/** The longest stretch one confirmation can name. */
export const MAX_COVERAGE_CONFIRMATION_DAYS = 366;

export const COVERAGE_CONFIRMATION_KINDS = ['confirmed', 'withdrawn'] as const;
export const coverageConfirmationKindSchema = z.enum(COVERAGE_CONFIRMATION_KINDS);
export type CoverageConfirmationKind = z.infer<typeof coverageConfirmationKindSchema>;

/** A stretch of days, both ends included. */
export const dayRangeSchema = z.object({ from: dateSchema, to: dateSchema });
export type DayRange = z.infer<typeof dayRangeSchema>;

/** A missing stretch: `days` is its length in calendar days (always above the threshold). */
export const coverageGapSchema = dayRangeSchema.extend({ days: z.number().int().min(1) });
export type CoverageGap = z.infer<typeof coverageGapSchema>;

/** The period of an import that skipped `rowsInvalid` unreadable lines. */
export const coverageIncompleteSchema = dayRangeSchema.extend({
  importId: idSchema,
  rowsInvalid: z.number().int().min(1),
});
export type CoverageIncomplete = z.infer<typeof coverageIncompleteSchema>;

/** One row of the confirmation list – a confirmation or the withdrawal of one. */
export const coverageConfirmationSchema = z.object({
  id: idSchema,
  accountId: idSchema,
  from: dateSchema,
  to: dateSchema,
  kind: coverageConfirmationKindSchema,
  /** For `withdrawn`: the confirmation that was taken back. */
  withdrawsId: idSchema.nullable(),
  createdAt: instantSchema,
});
export type CoverageConfirmation = z.infer<typeof coverageConfirmationSchema>;

/** `POST /bank/coverage/confirmations` – "no movements from … to …" (inclusive). */
export const createCoverageConfirmationRequestSchema = z
  .object({ accountId: idSchema, from: dateSchema, to: dateSchema })
  .superRefine((value, ctx) => {
    if (value.from > value.to) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: 'The end is before the start' });
      return;
    }
    const days =
      (Date.parse(`${value.to}T00:00:00Z`) - Date.parse(`${value.from}T00:00:00Z`)) / 86_400_000 +
      1;
    if (days > MAX_COVERAGE_CONFIRMATION_DAYS) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: 'The stretch is too long' });
    }
  });
export type CreateCoverageConfirmationRequest = z.infer<
  typeof createCoverageConfirmationRequestSchema
>;

/** `GET /bank/coverage` – one account or all active bank accounts. */
export const coverageQuerySchema = z.object({ accountId: idSchema.optional() });
export type CoverageQuery = z.infer<typeof coverageQuerySchema>;

/** A confirmation that is in force (confirmed and not taken back). */
export const coverageConfirmedRangeSchema = dayRangeSchema.extend({
  id: idSchema,
  createdAt: instantSchema,
});
export type CoverageConfirmedRange = z.infer<typeof coverageConfirmedRangeSchema>;

export const accountCoverageSchema = z.object({
  accountId: idSchema,
  name: z.string(),
  /** At least one import with a period. `false`: "Noch kein Kontoauszug importiert". */
  hasImports: z.boolean(),
  /** The days the imports cover, merged: overlapping and adjacent periods are one. */
  covered: z.array(dayRangeSchema),
  /** Confirmations in force, merged views are left to the client. */
  confirmed: z.array(coverageConfirmedRangeSchema),
  gaps: z.array(coverageGapSchema),
  /**
   * Periods of imports that skipped unreadable lines (R-BANK-01, R-BANK-07): their days count as
   * covered, but not without a gap – a hint like a gap. Optional for older readers.
   */
  incomplete: z.array(coverageIncompleteSchema).optional(),
  /** Last day covered by an import or a confirmation; `null` without any. */
  lastCoveredDay: dateSchema.nullable(),
  /** Days from `lastCoveredDay` to today; `null` without a covered day. */
  daysSinceLastCovered: z.number().int().nullable(),
  /** `daysSinceLastCovered` is above the threshold. */
  stale: z.boolean(),
});
export type AccountCoverage = z.infer<typeof accountCoverageSchema>;

export const coverageResponseSchema = z.object({
  today: dateSchema,
  /** The thresholds of the workspace (settings). */
  gapDays: z.number().int(),
  staleImportDays: z.number().int(),
  accounts: z.array(accountCoverageSchema),
});
export type CoverageResponse = z.infer<typeof coverageResponseSchema>;
