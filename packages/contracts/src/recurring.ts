import { z } from 'zod';
import {
  centsSchema,
  dateSchema,
  idSchema,
  instantSchema,
  pageOf,
  pageQuerySchema,
} from './common.ts';
import { invoiceDraftContentSchema, invoiceStatusSchema } from './invoices.ts';
import { mailSubjectSchema } from './mail.ts';

// Recurring invoices (REC-01 … REC-08; rules R-ABO-01 … R-ABO-08; screens SCR-26, SCR-27).
// Routes under `/api/v1/recurring`; reading needs `read`, everything else `write`.
//
// A template ("Abo") holds the content of an invoice and a schedule. Every scheduled date is a
// run: a daily job creates the invoice of each due run up to the stage the template allows
// (`automation`, R-ABO-03). A run is identified by its template and its scheduled date
// (`periodStart`) – the database refuses a second run for the same date, so a period is never
// billed twice (R-ABO-05). The invoice a run creates is an ordinary invoice (R-ABO-07).
//
// Rules a person can rely on:
// - The invoice date is the day the invoice is really created; the service period is the planned
//   one (R-ABO-06). The recipient's address is taken from the contact on every run.
// - Missed runs (server off) are made up, at most `RECURRING_MAX_CATCH_UP` per template and day;
//   each one is reported (`caughtUp`). Pausing is different: a resumed template continues with the
//   next date from today on – what fell into the pause is not billed afterwards.
// - A new template (or a changed schedule) starts with the first date from today on; dates in the
//   past are never billed by saving a template.
// - Sending without a person (`finalize_and_send`) needs a tested mailbox, a billing e-mail at
//   the contact and a complete invoice (R-ABO-04). If one is missing the invoice stays a draft
//   and the run reports why (`issue`). The mail goes only to the billing e-mail of the invoice's
//   contact, read at the moment of sending.
// - What a person starts ("Jetzt erzeugen", "Erneut versuchen") always ends as a draft: sending
//   by hand goes through the send dialog.

export const INTERVAL_UNITS = ['day', 'week', 'month', 'year'] as const;
export const intervalUnitSchema = z.enum(INTERVAL_UNITS);
export type IntervalUnit = z.infer<typeof intervalUnitSchema>;

/**
 * R-ABO-02. `calendar_month` (default): the calendar months of the interval starting with the
 * month of the run (monthly run on 07.07. → 01.07.–31.07.; quarterly → 01.07.–30.09.).
 * `previous_month`: the same number of months right before the month of the run.
 * `run_to_next`: from the run date to the day before the next run ("Termin zu Termin").
 * `none`: no period – the run date is the service date.
 * The two month rules need an interval in months or years.
 */
export const SERVICE_PERIOD_RULES = [
  'calendar_month',
  'run_to_next',
  'previous_month',
  'none',
] as const;
export const servicePeriodRuleSchema = z.enum(SERVICE_PERIOD_RULES);
export type ServicePeriodRule = z.infer<typeof servicePeriodRuleSchema>;

/** Rules that count in whole calendar months. */
export const MONTH_BASED_RULES: readonly ServicePeriodRule[] = ['calendar_month', 'previous_month'];

/**
 * R-ABO-03, glossary "Automatik-Stufe". `remind`: the run waits in "Erstellbereit" for a person ·
 * `draft` (default) · `finalize` · `finalize_and_send` (never a default; chosen per template).
 */
export const RECURRING_AUTOMATIONS = ['remind', 'draft', 'finalize', 'finalize_and_send'] as const;
export const recurringAutomationSchema = z.enum(RECURRING_AUTOMATIONS);
export type RecurringAutomation = z.infer<typeof recurringAutomationSchema>;

export const RECURRING_TEMPLATE_STATUSES = ['active', 'paused', 'ended'] as const;
export const recurringTemplateStatusSchema = z.enum(RECURRING_TEMPLATE_STATUSES);
export type RecurringTemplateStatus = z.infer<typeof recurringTemplateStatusSchema>;

/**
 * `due`: waits for a person (stage `remind`) · `created`: the invoice exists (see `outcome`) ·
 * `failed`: no invoice could be created (`errorCode`), can be tried again · `skipped`: a person
 * decided this date is not billed.
 */
export const RECURRING_RUN_STATUSES = ['due', 'created', 'failed', 'skipped'] as const;
export const recurringRunStatusSchema = z.enum(RECURRING_RUN_STATUSES);
export type RecurringRunStatus = z.infer<typeof recurringRunStatusSchema>;

/** How far a created run went: draft · finalized · finalized and queued for sending. */
export const RECURRING_RUN_OUTCOMES = ['draft', 'finalized', 'queued'] as const;
export const recurringRunOutcomeSchema = z.enum(RECURRING_RUN_OUTCOMES);
export type RecurringRunOutcome = z.infer<typeof recurringRunOutcomeSchema>;

/**
 * Why a created run stopped before the stage of its template (R-ABO-04): the invoice could not be
 * finalized (`errorCode` of the invoices module, e.g. `INVOICE_INCOMPLETE`), or it could not be
 * sent (`errorCode` e.g. `RECURRING_AUTO_SEND_NOT_POSSIBLE`, `MAIL_ACCOUNT_NOT_VERIFIED`).
 */
export const RECURRING_RUN_ISSUES = ['finalize_blocked', 'send_blocked'] as const;
export const recurringRunIssueSchema = z.enum(RECURRING_RUN_ISSUES);
export type RecurringRunIssue = z.infer<typeof recurringRunIssueSchema>;

export const RECURRING_RUN_TRIGGERS = ['schedule', 'manual'] as const;
export const recurringRunTriggerSchema = z.enum(RECURRING_RUN_TRIGGERS);
export type RecurringRunTrigger = z.infer<typeof recurringRunTriggerSchema>;

/** R-ABO-06: at most this many missed runs per template and job run; the rest follows the next day. */
export const RECURRING_MAX_CATCH_UP = 12;
/** REC-07: the detail page shows this many coming dates. */
export const RECURRING_PREVIEW_COUNT = 6;
export const RECURRING_MAX_INTERVAL_COUNT = 366;

/** A stable error code, never a message (messages may carry data). */
export const recurringErrorCodeSchema = z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/);

// ───────────────────────────── schedule ─────────────────────────────

const scheduleShape = z.object({
  /** Every N units (REC-03). */
  intervalCount: z.number().int().min(1).max(RECURRING_MAX_INTERVAL_COUNT),
  intervalUnit: intervalUnitSchema,
  /** The first date; later dates keep its day of the month (R-ABO-01). */
  startDate: dateSchema,
  /** Optional last day: dates after it are not billed; then the template ends (R-ABO-08). */
  endDate: dateSchema.nullable(),
  servicePeriodRule: servicePeriodRuleSchema,
});

export const recurringScheduleSchema = scheduleShape.superRefine((value, ctx) => {
  if (value.endDate !== null && value.endDate < value.startDate) {
    ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'Before the start date' });
  }
  if (
    MONTH_BASED_RULES.includes(value.servicePeriodRule) &&
    value.intervalUnit !== 'month' &&
    value.intervalUnit !== 'year'
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['servicePeriodRule'],
      message: 'Needs an interval in months or years',
    });
  }
});
export type RecurringSchedule = z.infer<typeof recurringScheduleSchema>;

// ───────────────────────────── template content ─────────────────────────────

/**
 * What every invoice of the template contains. Dates are not part of it: the invoice date is the
 * day of creation, the service date or period follows from the schedule. The contact is a field
 * of the template; `recipient` is the editor's copy for the preview – every run takes the current
 * address of the contact.
 */
export const recurringContentSchema = invoiceDraftContentSchema.omit({
  contactId: true,
  invoiceDate: true,
  serviceDate: true,
  servicePeriodStart: true,
  servicePeriodEnd: true,
});
export type RecurringContent = z.infer<typeof recurringContentSchema>;

/** The mail of the stage `finalize_and_send`, with `{{placeholders}}`; `null`: the default mail template. */
export const recurringMailSchema = z.object({
  subject: mailSubjectSchema,
  body: z.string().trim().min(1).max(5000),
});
export type RecurringMail = z.infer<typeof recurringMailSchema>;

/** `POST /recurring` – a new template; it starts `active`. */
export const recurringTemplateInputSchema = z.object({
  contactId: idSchema,
  content: recurringContentSchema,
  schedule: recurringScheduleSchema,
  automation: recurringAutomationSchema.default('draft'),
  mail: recurringMailSchema.nullable().default(null),
});
export type RecurringTemplateInput = z.input<typeof recurringTemplateInputSchema>;

/**
 * `PUT /recurring/:id` – the whole template. `revision` is the one the client read: if the
 * template changed in between, 409 `RECURRING_TEMPLATE_STALE`. Changes affect future runs only
 * (R-ABO-07); a changed schedule starts again with its first date from today on.
 */
export const updateRecurringTemplateRequestSchema = recurringTemplateInputSchema.extend({
  revision: z.number().int().min(1),
});
export type UpdateRecurringTemplateRequest = z.input<typeof updateRecurringTemplateRequestSchema>;

// ───────────────────────────── what the API returns ─────────────────────────────

/** One coming date with the service of its invoice (REC-07). */
export const recurringOccurrenceSchema = z.object({
  /** The scheduled date (also the key of the run). */
  date: dateSchema,
  /** `null` with the rule `none`: the invoice's service date is the day it is created. */
  servicePeriodStart: dateSchema.nullable(),
  servicePeriodEnd: dateSchema.nullable(),
});
export type RecurringOccurrence = z.infer<typeof recurringOccurrenceSchema>;

export const recurringTemplateSchema = z.object({
  id: idSchema,
  status: recurringTemplateStatusSchema,
  /** Counts up with every change. */
  revision: z.number().int().min(1),
  contactId: idSchema,
  content: recurringContentSchema,
  schedule: scheduleShape,
  automation: recurringAutomationSchema,
  mail: recurringMailSchema.nullable(),
  /** The total of one invoice (calculated from the content, R-GELD-03). */
  grossCents: centsSchema,
  /** The total converted to one month (REC-01, "Monatswert"). */
  monthlyCents: centsSchema,
  /** The next scheduled date; `null` when ended (or paused without a further date). */
  nextRunDate: dateSchema.nullable(),
  /** The scheduled date of the latest run. */
  lastPeriodStart: dateSchema.nullable(),
  /**
   * R-ABO-05: the last day the template has billed (or reserved in a waiting run) – the end of
   * the latest service period, without a period the date. A changed schedule continues after it.
   */
  billedUntil: dateSchema.nullable(),
  /** The next `RECURRING_PREVIEW_COUNT` dates (none when paused or ended). */
  upcoming: z.array(recurringOccurrenceSchema),
  /**
   * R-ABO-04, for the stage `finalize_and_send`, as of now: a tested mailbox and a billing e-mail
   * at the contact are there. `billingEmailMissing` tells which of the two is lacking.
   */
  autoSendReady: z.boolean(),
  billingEmailMissing: z.boolean(),
  pausedAt: instantSchema.nullable(),
  endedAt: instantSchema.nullable(),
  createdAt: instantSchema,
  updatedAt: instantSchema,
});
export type RecurringTemplate = z.infer<typeof recurringTemplateSchema>;

/** The tabs of the list (REC-01). `due` ("Erstellbereit"): runs wait for a person. */
export const RECURRING_LIST_TABS = ['all', 'active', 'paused', 'due', 'ended'] as const;
export const recurringListTabSchema = z.enum(RECURRING_LIST_TABS);
export type RecurringListTab = z.infer<typeof recurringListTabSchema>;

export const recurringListItemSchema = z.object({
  id: idSchema,
  status: recurringTemplateStatusSchema,
  contactId: idSchema,
  /** First line of the recipient. */
  recipientName: z.string().nullable(),
  subject: z.string().nullable(),
  intervalCount: z.number().int(),
  intervalUnit: intervalUnitSchema,
  startDate: dateSchema,
  endDate: dateSchema.nullable(),
  automation: recurringAutomationSchema,
  nextRunDate: dateSchema.nullable(),
  grossCents: centsSchema,
  monthlyCents: centsSchema,
  /** Runs waiting for a person (`due`). */
  dueCount: z.number().int().min(0),
  /** Runs that need a look (failed, stopped early, made up) and were not acknowledged. */
  attentionCount: z.number().int().min(0),
  updatedAt: instantSchema,
});
export type RecurringListItem = z.infer<typeof recurringListItemSchema>;

/** `GET /recurring` – earliest next date first, ended templates last. */
export const recurringListQuerySchema = pageQuerySchema.extend({
  tab: recurringListTabSchema.default('all'),
  /** Every word must occur in recipient or subject. */
  q: z.string().trim().max(200).optional(),
  contactId: idSchema.optional(),
});
export type RecurringListQuery = z.infer<typeof recurringListQuerySchema>;
export const recurringListResponseSchema = pageOf(recurringListItemSchema);

/** `GET /recurring/summary` – numbers at the tabs and the recurring turnover (SCR-26). */
export const recurringSummarySchema = z.object({
  counts: z.object({
    all: z.number().int().min(0),
    active: z.number().int().min(0),
    paused: z.number().int().min(0),
    due: z.number().int().min(0),
    ended: z.number().int().min(0),
  }),
  /** Sum of the monthly values of the active templates. */
  monthlyCents: centsSchema,
});
export type RecurringSummary = z.infer<typeof recurringSummarySchema>;

/** One run in the history (REC-08). */
export const recurringRunSchema = z.object({
  id: idSchema,
  templateId: idSchema,
  /** The scheduled date this run bills. */
  periodStart: dateSchema,
  servicePeriodStart: dateSchema.nullable(),
  servicePeriodEnd: dateSchema.nullable(),
  status: recurringRunStatusSchema,
  outcome: recurringRunOutcomeSchema.nullable(),
  issue: recurringRunIssueSchema.nullable(),
  /** With `failed` and with an `issue`: the stable code of what went wrong. */
  errorCode: recurringErrorCodeSchema.nullable(),
  /** Made up later than planned (R-ABO-06). */
  caughtUp: z.boolean(),
  trigger: recurringRunTriggerSchema,
  /** `null` until created – and when its draft was discarded later. */
  invoiceId: idSchema.nullable(),
  invoiceNumber: z.string().nullable(),
  invoiceStatus: invoiceStatusSchema.nullable(),
  /** The queued mail (outcome `queued`); its delivery state is in the delivery log. */
  mailMessageId: idSchema.nullable(),
  createdAt: instantSchema,
  completedAt: instantSchema.nullable(),
  acknowledgedAt: instantSchema.nullable(),
});
export type RecurringRun = z.infer<typeof recurringRunSchema>;

/** `GET /recurring/:id/runs` – newest first. */
export const recurringRunListResponseSchema = z.object({ items: z.array(recurringRunSchema) });

/**
 * What needs a person (the worklist "Zu erledigen", the worklist, reads it through
 * `public.ts` `listAttention`; `GET /recurring/attention` serves the same).
 * - `run_due`: stage `remind`, the invoice waits to be created.
 * - `run_failed`: no invoice could be created.
 * - `finalize_blocked` / `send_blocked`: the invoice stayed a draft (R-ABO-04).
 * - `caught_up`: made up later than planned (R-ABO-06).
 * - `backlog`: more missed dates than one job run makes up; the rest follows.
 */
export const RECURRING_ATTENTION_KINDS = [
  'run_due',
  'run_failed',
  'finalize_blocked',
  'send_blocked',
  'caught_up',
  'backlog',
  /** R-ABO-05: a date was skipped because its service period was billed already. */
  'period_skipped',
] as const;
export const recurringAttentionKindSchema = z.enum(RECURRING_ATTENTION_KINDS);
export type RecurringAttentionKind = z.infer<typeof recurringAttentionKindSchema>;

export const recurringAttentionItemSchema = z.object({
  kind: recurringAttentionKindSchema,
  templateId: idSchema,
  /** `null` for `backlog`. */
  runId: idSchema.nullable(),
  periodStart: dateSchema.nullable(),
  invoiceId: idSchema.nullable(),
  errorCode: recurringErrorCodeSchema.nullable(),
});
export type RecurringAttentionItem = z.infer<typeof recurringAttentionItemSchema>;
export const recurringAttentionResponseSchema = z.object({
  items: z.array(recurringAttentionItemSchema),
});

export const RECURRING_ERROR_CODES = [
  /** 409 – the template changed since `revision` was read. */
  'RECURRING_TEMPLATE_STALE',
  /** 409 – an ended template does not change any more (R-ABO-08). */
  'RECURRING_TEMPLATE_ENDED',
  /** 409 – the action does not fit the status (pause a paused template, resume an active one). */
  'RECURRING_TEMPLATE_STATUS',
  /** 409 – "Jetzt erzeugen": the schedule has no further date (end date reached). */
  'RECURRING_NO_FURTHER_DATE',
  /** 409 – the run is not waiting (`due`) or failed: nothing to create or skip. */
  'RECURRING_RUN_NOT_OPEN',
  /** 409 – only a created run (or one skipped because its period was billed) can be acknowledged. */
  'RECURRING_RUN_NOT_DONE',
  /** Stored as `errorCode` of a run, never answered: sending without a person is not possible. */
  'RECURRING_AUTO_SEND_NOT_POSSIBLE',
  /**
   * Stored as `errorCode` of a skipped run, never answered (R-ABO-05): its service period was
   * billed already by an earlier run of the template (e.g. after the rule or start day changed).
   */
  'RECURRING_PERIOD_ALREADY_BILLED',
] as const;
export type RecurringErrorCode = (typeof RECURRING_ERROR_CODES)[number];
