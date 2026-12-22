import { z } from 'zod';
import { centsSchema, dateSchema, idSchema, instantSchema } from './common.ts';
import { quarterSchema } from './receipts.ts';

// Tax reserve and prepayments (R-RES-01, R-FRIST-02). BillJack computes no
// tax: it shows how much should be put aside by the rate the user chose herself, and reminds of
// the prepayments she entered from her notice. The reserve is no booking and has no effect on the
// EÜR. Settings and notices are append-only: a change is a new row, the newest one applies.

// ── settings ────────────────────────────────────────────────────────────────────────────────

/** The user's own rate in hundredths of a percent: 3000 = 30,00 %. No default. */
export const taxReserveRateBpSchema = z.number().int().min(0).max(10_000);

/** One row of the settings history, newest first. */
export const taxReserveSettingSchema = z.object({
  id: idSchema,
  enabled: z.boolean(),
  rateBp: taxReserveRateBpSchema.nullable(),
  validFrom: dateSchema,
  createdAt: instantSchema,
});
export type TaxReserveSetting = z.infer<typeof taxReserveSettingSchema>;

/** `GET /tax-reserve/settings` – off and without a rate until the first save. */
export const taxReserveSettingsSchema = z.object({
  enabled: z.boolean(),
  rateBp: taxReserveRateBpSchema.nullable(),
  /** Since when the current setting applies; `null` before the first save. */
  validFrom: dateSchema.nullable(),
  history: z.array(taxReserveSettingSchema),
});
export type TaxReserveSettings = z.infer<typeof taxReserveSettingsSchema>;

/** `PUT /tax-reserve/settings` – switching on needs a rate; off keeps the last one. */
export const saveTaxReserveSettingsRequestSchema = z
  .object({
    enabled: z.boolean(),
    rateBp: taxReserveRateBpSchema.nullable(),
  })
  .refine((value) => !value.enabled || value.rateBp !== null, {
    path: ['rateBp'],
    message: 'A rate is required to switch the reserve on',
  });
export type SaveTaxReserveSettingsRequest = z.infer<typeof saveTaxReserveSettingsRequestSchema>;

// ── prepayment notices (Vorauszahlungsbescheid) ─────────────────────────────────────────────

const taxYearSchema = z.number().int().min(2020).max(2100);

/** At most 10 Mio. € per quarter – far beyond any prepayment, below the integer column. */
const quarterAmountSchema = z.number().int().min(0).max(1_000_000_000);

export const taxPrepaymentNoticeSchema = z.object({
  id: idSchema,
  taxYear: z.number().int(),
  q1Cents: centsSchema,
  q2Cents: centsSchema,
  q3Cents: centsSchema,
  q4Cents: centsSchema,
  totalCents: centsSchema,
  /** The date printed on the notice, if the user entered it. */
  noticeDate: dateSchema.nullable(),
  /** The newest notice of its year: the one that applies. */
  current: z.boolean(),
  createdAt: instantSchema,
});
export type TaxPrepaymentNotice = z.infer<typeof taxPrepaymentNoticeSchema>;

/** `GET /tax-reserve/notices?year=` – newest first, all years without `year`. */
export const taxPrepaymentNoticeQuerySchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100).optional(),
});
export type TaxPrepaymentNoticeQuery = z.infer<typeof taxPrepaymentNoticeQuerySchema>;

export const taxPrepaymentNoticeListSchema = z.object({
  items: z.array(taxPrepaymentNoticeSchema),
});
export type TaxPrepaymentNoticeList = z.infer<typeof taxPrepaymentNoticeListSchema>;

/** `POST /tax-reserve/notices` – a changed notice is a new one; the newest of a year applies. */
export const createTaxPrepaymentNoticeRequestSchema = z.object({
  taxYear: taxYearSchema,
  q1Cents: quarterAmountSchema,
  q2Cents: quarterAmountSchema,
  q3Cents: quarterAmountSchema,
  q4Cents: quarterAmountSchema,
  /** The date printed on the notice; `null` if the user leaves it out. */
  noticeDate: dateSchema.nullable(),
});
export type CreateTaxPrepaymentNoticeRequest = z.infer<
  typeof createTaxPrepaymentNoticeRequestSchema
>;

// ── overview (card "Rücklage", R-RES-01, R-FRIST-02) ────────────────────────────────────────

/** One prepayment date of the notice (R-FRIST-02). */
export const taxPrepaymentQuarterSchema = z.object({
  quarter: z.number().int().min(1).max(4),
  /** 10.03., 10.06., 10.09., 10.12. of the year (§ 37 Abs. 1 EStG). */
  nominalDate: dateSchema,
  /** The nominal day or, on a Saturday, Sunday or nationwide holiday, the next working day. */
  dueDate: dateSchema,
  amountCents: centsSchema,
  /** Sum of the amounts of this and the earlier quarters. */
  cumulativeCents: centsSchema,
  /** The payments of the year reach `cumulativeCents`. */
  paid: z.boolean(),
});
export type TaxPrepaymentQuarter = z.infer<typeof taxPrepaymentQuarterSchema>;

export const taxReserveOverviewSchema = z.discriminatedUnion('enabled', [
  z.object({ enabled: z.literal(false), year: z.number().int() }),
  z.object({
    enabled: z.literal(true),
    year: z.number().int(),
    today: dateSchema,
    rateBp: taxReserveRateBpSchema,
    /** Profit of the running year from the EÜR (`reports`), the same figure as there. */
    profitCents: centsSchema,
    /** R-RES-01: max(0, profit) × rate, rounded half up to the cent. */
    targetCents: centsSchema,
    /** Payments of the year booked on the category "Einkommensteuer / Vorauszahlung (privat)". */
    paidCents: centsSchema,
    /** max(0, target − paid). */
    openCents: centsSchema,
    /** max(0, paid − target): more paid than the user's rate asks for. */
    overpaidCents: centsSchema,
    /** The category the payments are read from; `null` if the workspace has none. */
    categoryId: idSchema.nullable(),
    /** The balances of all bank accounts (not cash, not "private"). */
    bankBalance: z.object({
      totalCents: centsSchema,
      accountCount: z.number().int().min(0),
      /** The latest import of these accounts. */
      lastImportAt: instantSchema.nullable(),
    }),
    /** For information only: § 13b tax of the running quarter from the existing report. */
    reverseCharge: z.object({ period: quarterSchema, taxCents: centsSchema }),
    /** The notice of the year that applies; `null` without one. */
    prepayments: z
      .object({
        noticeId: idSchema,
        noticeDate: dateSchema.nullable(),
        totalCents: centsSchema,
        quarters: z.array(taxPrepaymentQuarterSchema).length(4),
      })
      .nullable(),
  }),
]);
export type TaxReserveOverview = z.infer<typeof taxReserveOverviewSchema>;
