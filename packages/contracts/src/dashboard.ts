import { z } from 'zod';
import { centsSchema, dateSchema, idSchema } from './common.ts';
import { paymentAccountKindSchema } from './banking.ts';
import { thresholdLevelSchema } from './invoices.ts';

// Overview and worklist (DSH-01 … DSH-07, PLT-05, R-KU-04). The overview
// owns no data: every figure comes from the module that owns it (the EÜR figures from `reports`,
// so overview and EÜR never differ). The worklist is a register: a module announces its entries
// in its manifest (`workItems`), the dashboard module collects them.

// ── worklist "Zu erledigen" (PLT-05) ───────────────────────────────────────────────────────

export const WORK_ITEM_SEVERITIES = ['info', 'warning', 'urgent'] as const;
export const workItemSeveritySchema = z.enum(WORK_ITEM_SEVERITIES);
export type WorkItemSeverity = z.infer<typeof workItemSeveritySchema>;

/** A target inside the web app: starts with one `/`, no scheme, no host, no backslash. */
export const workItemHrefSchema = z
  .string()
  .max(300)
  .regex(/^\/(?![/\\])[^\s\\]*$/, 'Only relative paths of the web app');

/** Stable, machine readable: `<module>_<what>`, e.g. `invoice_overdue`. */
export const workItemKindSchema = z.string().regex(/^[a-z][a-z0-9_]{0,59}$/);

export const workItemSchema = z.object({
  /** Stable and unique per entry (`<source>:<record>`), e.g. for the "done" state in the client. */
  key: z.string().min(1).max(200),
  kind: workItemKindSchema,
  severity: workItemSeveritySchema,
  /** One German sentence. */
  title: z.string().min(1).max(200),
  detail: z.string().min(1).max(400).optional(),
  /** Where the work gets done. */
  href: workItemHrefSchema,
  dueDate: dateSchema.optional(),
  /** How many records the entry stands for (aggregated entries). */
  count: z.number().int().min(1).optional(),
});
export type WorkItem = z.infer<typeof workItemSchema>;

/** The kind of the placeholder entry for a source that could not be read. */
export const WORK_ITEM_SOURCE_FAILED = 'source_failed';

/** `GET /dashboard/work-items` – most urgent first, then the earliest due date. */
export const workItemsResponseSchema = z.object({
  items: z.array(workItemSchema),
});
export type WorkItemsResponse = z.infer<typeof workItemsResponseSchema>;

// ── small-business guard (DSH-04, R-KU-04) ─────────────────────────────────────────────────

export const GUARD_GAUGE_KINDS = [
  /** 25.000 €: above it, next year is taxed by the regular rules. */
  'next_year',
  /** 100.000 € (25.000 € in the founding year): above it, the regular rules apply at once. */
  'current_year',
] as const;
export const guardGaugeKindSchema = z.enum(GUARD_GAUGE_KINDS);
export type GuardGaugeKind = z.infer<typeof guardGaugeKindSchema>;

export const guardGaugeSchema = z.object({
  kind: guardGaugeKindSchema,
  limitCents: centsSchema,
  /** Received turnover of the year as a whole percent of the limit (rounded down). */
  percent: z.number().int().min(0),
  level: thresholdLevelSchema,
  /** Straight-line projection to the end of the year; `null` outside the running year. */
  projectedCents: centsSchema.nullable(),
  projectedLevel: thresholdLevelSchema.nullable(),
});
export type GuardGauge = z.infer<typeof guardGaugeSchema>;

export const smallBusinessGuardSchema = z.object({
  year: z.number().int(),
  isFoundingYear: z.boolean(),
  /** R-KU-06 total turnover of the year – not the Betriebseinnahmen of the EÜR. */
  turnoverCents: centsSchema,
  previousYearTurnoverCents: centsSchema,
  /** The year before was above 25.000 €: the regular rules would apply this year already. */
  previousYearOverLimit: z.boolean(),
  gauges: z.array(guardGaugeSchema).min(1),
  /** The highest level of the gauges (received turnover, not the projection). */
  level: thresholdLevelSchema,
});
export type SmallBusinessGuard = z.infer<typeof smallBusinessGuardSchema>;

// ── figures (DSH-02, DSH-03, DSH-05, DSH-06, DSH-07) ───────────────────────────────────────

const countSchema = z.number().int().min(0);

/** `GET /dashboard` – `year` defaults to the current year, `month` to the current month of it. */
export const dashboardQuerySchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
});
export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;

export const periodFiguresSchema = z.object({
  incomeCents: centsSchema,
  expenseCents: centsSchema,
  /** Negative for a loss. */
  profitCents: centsSchema,
});
export type PeriodFigures = z.infer<typeof periodFiguresSchema>;

/** Twelve entries; `null` for months that have not begun. */
const monthSeries = z.array(centsSchema.nullable()).length(12);

export const dashboardSchema = z.object({
  today: dateSchema,
  year: z.number().int(),
  /** The month of the month figures; `null` for a year other than the running one without `month`. */
  month: z.number().int().min(1).max(12).nullable(),
  /** From the EÜR (R-EUR-01) – the same numbers `GET /reports/euer` gives for the year. */
  yearFigures: periodFiguresSchema,
  monthFigures: periodFiguresSchema.nullable(),
  months: z.object({ income: monthSeries, expense: monthSeries, profit: monthSeries }),
  invoices: z.object({
    openCount: countSchema,
    openCents: centsSchema,
    overdueCount: countSchema,
    overdueCents: centsSchema,
    draftCount: countSchema,
  }),
  /** DSH-06: what has no counterpart yet. */
  completeness: z.object({
    /** Bank lines with something left to allocate. */
    transactionsWithoutDocument: countSchema,
    /** Finalized receipts with something left to pay. */
    receiptsWithoutPayment: countSchema,
    receiptsOpenCents: centsSchema,
  }),
  accounts: z.object({
    items: z.array(
      z.object({
        id: idSchema,
        name: z.string(),
        kind: paymentAccountKindSchema,
        balanceCents: centsSchema,
      }),
    ),
    totalCents: centsSchema,
  }),
  recentTransactions: z.array(
    z.object({
      id: idSchema,
      bookingDate: dateSchema,
      counterpartyName: z.string().nullable(),
      amountCents: centsSchema,
    }),
  ),
  /** DSH-07: recurring invoices due in the next `upcomingDays` days. */
  upcomingRecurring: z.array(
    z.object({
      templateId: idSchema,
      nextRunDate: dateSchema,
      recipientName: z.string().nullable(),
      grossCents: centsSchema,
    }),
  ),
  upcomingDays: z.number().int().min(1),
  /** `null` when the regular rules apply (no guard needed). */
  guard: smallBusinessGuardSchema.nullable(),
});
export type Dashboard = z.infer<typeof dashboardSchema>;
