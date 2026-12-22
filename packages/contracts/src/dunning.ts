import { z } from 'zod';
import { centsSchema, dateSchema, idSchema, instantSchema } from './common.ts';
import { fileRefSchema } from './kernel/files.ts';

// Dunning (INV-16, INV-18; routes under `/api/v1/dunning`).
//
// Nothing is ever sent by itself. The worklist suggests which open invoice could get which
// reminder; the person creates the letter, looks at the mail in the send dialog
// and sends it. Levels and their days are settings of the workspace. A fee or interest is only ever
// an amount the person enters – no rate is built in and nothing is calculated from the law
// (R-MAHN-01: presets for texts, never computed). A created letter (`dunning_notices`) is frozen:
// its amounts, texts and PDF never change; only the first sending is marked.

/** At most this many levels (reminder, 1st, 2nd dunning … ). */
export const DUNNING_MAX_LEVELS = 5;

/**
 * The placeholders of dunning texts: those of an invoice mail that fit, and the amounts of the
 * letter. `dunning.*` values come from the letter, never from a calculation of the law.
 */
export const DUNNING_PLACEHOLDER_KEYS = [
  'company.name',
  'company.owner',
  'contact.greeting',
  'contact.name',
  'contact.person',
  'contact.number',
  'document.number',
  'document.date',
  'document.total',
  'invoice.due_date',
  'dunning.level_name',
  'dunning.days_overdue',
  'dunning.open_amount',
  'dunning.fee',
  'dunning.interest',
  'dunning.total',
  'dunning.payment_deadline',
] as const;
export const dunningPlaceholderKeySchema = z.enum(DUNNING_PLACEHOLDER_KEYS);
export type DunningPlaceholderKey = z.infer<typeof dunningPlaceholderKeySchema>;

// ───────────────────────────── levels (settings) ─────────────────────────────

export const dunningLevelSchema = z.object({
  /** 1, 2, 3 … – in this order the letters follow each other. */
  level: z.number().int().min(1).max(DUNNING_MAX_LEVELS),
  /** "Zahlungserinnerung", "1. Mahnung" – the title of the letter. */
  name: z.string().trim().min(1).max(60),
  /** From this many days after the due date the level is suggested. */
  daysAfterDue: z.number().int().min(1).max(365),
  /** Subject of the mail; placeholders of `DUNNING_PLACEHOLDER_KEYS`. */
  subject: z.string().trim().min(1).max(200),
  /** The text of the letter (PDF). */
  letterText: z.string().trim().min(1).max(5000),
  /** The text of the mail the letter is attached to. */
  mailBody: z.string().trim().min(1).max(5000),
  /**
   * A fee the person wants to suggest for this level, in cents; `null`: none. Only a preset for
   * the dialog – the letter carries what is entered there.
   */
  feeCents: centsSchema.min(0).max(100_000).nullable(),
});
export type DunningLevel = z.infer<typeof dunningLevelSchema>;

/** Numbered 1…n without gaps, days strictly increasing. */
export const dunningLevelsSchema = z
  .array(dunningLevelSchema)
  .min(1)
  .max(DUNNING_MAX_LEVELS)
  .superRefine((levels, context) => {
    levels.forEach((entry, index) => {
      if (entry.level !== index + 1) {
        context.addIssue({
          code: 'custom',
          path: [index, 'level'],
          message: 'Levels are numbered 1, 2, 3 … in order',
        });
      }
      const before = levels[index - 1];
      if (before && entry.daysAfterDue <= before.daysAfterDue) {
        context.addIssue({
          code: 'custom',
          path: [index, 'daysAfterDue'],
          message: 'Each level comes later than the one before',
        });
      }
    });
  });

/**
 * What a workspace starts with until the person saves own levels (not written by reading):
 * reminder after 7 days, 1st dunning after 14, 2nd after 28 – no fees.
 */
export const DEFAULT_DUNNING_LEVELS: readonly DunningLevel[] = [
  {
    level: 1,
    name: 'Zahlungserinnerung',
    daysAfterDue: 7,
    subject: 'Zahlungserinnerung zur Rechnung {{document.number}}',
    letterText:
      '{{contact.greeting}},\n\nsicher ist es nur untergegangen: Die Rechnung {{document.number}} vom {{document.date}} war am {{invoice.due_date}} fällig. Offen sind noch {{dunning.open_amount}}.\n\nBitte überweise den Betrag bis zum {{dunning.payment_deadline}}. Hat sich die Zahlung mit diesem Schreiben überschnitten, ist alles in Ordnung.\n\nViele Grüße\n{{company.owner}}',
    mailBody:
      '{{contact.greeting}},\n\nanbei eine freundliche Erinnerung an die Rechnung {{document.number}}.\n\nViele Grüße\n{{company.owner}}',
    feeCents: null,
  },
  {
    level: 2,
    name: '1. Mahnung',
    daysAfterDue: 14,
    subject: '1. Mahnung zur Rechnung {{document.number}}',
    letterText:
      '{{contact.greeting}},\n\ndie Rechnung {{document.number}} vom {{document.date}} ist seit {{dunning.days_overdue}} Tagen fällig. Offen sind {{dunning.total}}.\n\nBitte überweise den Betrag bis zum {{dunning.payment_deadline}}.\n\nViele Grüße\n{{company.owner}}',
    mailBody:
      '{{contact.greeting}},\n\nanbei die 1. Mahnung zur Rechnung {{document.number}}.\n\nViele Grüße\n{{company.owner}}',
    feeCents: null,
  },
  {
    level: 3,
    name: '2. Mahnung',
    daysAfterDue: 28,
    subject: '2. Mahnung zur Rechnung {{document.number}}',
    letterText:
      '{{contact.greeting}},\n\nleider ist die Rechnung {{document.number}} vom {{document.date}} trotz Erinnerung noch offen. Offen sind {{dunning.total}}.\n\nBitte überweise den Betrag bis zum {{dunning.payment_deadline}}.\n\nViele Grüße\n{{company.owner}}',
    mailBody:
      '{{contact.greeting}},\n\nanbei die 2. Mahnung zur Rechnung {{document.number}}.\n\nViele Grüße\n{{company.owner}}',
    feeCents: null,
  },
];

/** Days between creating a letter and the new payment deadline when nothing else is entered. */
export const DEFAULT_DUNNING_DEADLINE_DAYS = 7;

/**
 * R-MAHN-01 (§ 288 Abs. 5 BGB): the flat fee on default a business customer owes. Only offered for
 * businesses, only filled in on a click – never calculated or added by itself.
 */
export const LATE_PAYMENT_FLAT_FEE_CENTS = 4000;

/** `GET /dunning/settings` – the saved levels, or the defaults (`isDefault`). */
export const dunningSettingsSchema = z.object({
  levels: z.array(dunningLevelSchema),
  isDefault: z.boolean(),
  updatedAt: instantSchema.nullable(),
});
export type DunningSettings = z.infer<typeof dunningSettingsSchema>;

/** `PUT /dunning/settings` – replaces all levels. */
export const saveDunningSettingsRequestSchema = z.object({ levels: dunningLevelsSchema });
export type SaveDunningSettingsRequest = z.infer<typeof saveDunningSettingsRequestSchema>;

// ───────────────────────────── worklist ─────────────────────────────

/**
 * An overdue invoice with an open amount (`open`, `partially_paid`). Paid and cancelled invoices
 * never appear. `suggestedLevel`: the highest level whose days have passed and that is higher
 * than the last letter; `null`: nothing to do yet.
 */
export const dunningCandidateSchema = z.object({
  invoiceId: idSchema,
  number: z.string(),
  contactId: idSchema.nullable(),
  recipientName: z.string().nullable(),
  invoiceDate: dateSchema.nullable(),
  dueDate: dateSchema,
  daysOverdue: z.number().int().min(1),
  openCents: centsSchema,
  lastLevel: z.number().int().nullable(),
  lastNoticeDate: dateSchema.nullable(),
  /**
   * The payment deadline of the last letter while it still runs (the deadline day included);
   * `null` without a letter or once it has passed. Until then no next level is suggested.
   */
  deadlineRunsUntil: dateSchema.nullable(),
  suggestedLevel: z.number().int().nullable(),
});
export type DunningCandidate = z.infer<typeof dunningCandidateSchema>;

export const dunningCandidateQuerySchema = z.object({
  /** `due` (default): only those with a suggested level; `all`: every overdue invoice. */
  scope: z.enum(['due', 'all']).default('due'),
});
export const dunningCandidateListSchema = z.object({ items: z.array(dunningCandidateSchema) });

// ───────────────────────────── letters ─────────────────────────────

/** `POST /dunning/notices` – the person decides level, deadline, fee, interest and text. */
export const createDunningNoticeRequestSchema = z.object({
  invoiceId: idSchema,
  level: z.number().int().min(1).max(DUNNING_MAX_LEVELS),
  /** New payment deadline; on or after today. */
  paymentDeadline: dateSchema,
  /** Entered by the person; 0: none. Never calculated (R-MAHN-01). */
  feeCents: centsSchema.min(0).max(100_000),
  /** Entered by the person; 0: none. Never calculated (R-MAHN-01). */
  interestCents: centsSchema.min(0).max(10_000_000),
  /** The text of the letter; placeholders of `DUNNING_PLACEHOLDER_KEYS`. */
  letterText: z.string().trim().min(1).max(5000),
});
export type CreateDunningNoticeRequest = z.infer<typeof createDunningNoticeRequestSchema>;

export const dunningNoticeSchema = z.object({
  id: idSchema,
  invoiceId: idSchema,
  invoiceNumber: z.string(),
  contactId: idSchema.nullable(),
  level: z.number().int(),
  levelName: z.string(),
  noticeDate: dateSchema,
  /** The due date of the invoice. */
  dueDate: dateSchema,
  daysOverdue: z.number().int(),
  paymentDeadline: dateSchema,
  /** What was open on the invoice when the letter was written. */
  openCents: centsSchema,
  feeCents: centsSchema,
  interestCents: centsSchema,
  /** open + fee + interest: the amount the letter asks for (GiroCode amount). */
  totalCents: centsSchema,
  /** The subject of the mail and the letter text, placeholders resolved. */
  subject: z.string(),
  letterText: z.string(),
  mailBody: z.string(),
  pdf: fileRefSchema,
  sentAt: instantSchema.nullable(),
  createdAt: instantSchema,
});
export type DunningNotice = z.infer<typeof dunningNoticeSchema>;

export const dunningNoticeListQuerySchema = z.object({ invoiceId: idSchema });
export const dunningNoticeListSchema = z.object({ items: z.array(dunningNoticeSchema) });

export const dunningPdfQuerySchema = z.object({ download: z.enum(['1']).optional() });

// ───────────────────────────── errors ─────────────────────────────

/** `DUNNING_NOT_DUNNABLE`: the invoice is a draft, paid, cancelled, a correction or not overdue. */
export const dunningNotDunnableErrorDetailsSchema = z.object({
  reason: z.enum(['not_finalized', 'not_open', 'not_overdue', 'correction']),
});

/** `DUNNING_LEVEL_UNKNOWN`: the level is not one of the settings. */
export const dunningLevelUnknownErrorDetailsSchema = z.object({ level: z.number().int() });

/** `DUNNING_DEADLINE_INVALID`: the deadline lies before the day of the letter. */
export const dunningDeadlineInvalidErrorDetailsSchema = z.object({ noticeDate: dateSchema });

/** `DUNNING_PLACEHOLDER_UNKNOWN`: a `{{…}}` in the text that dunning texts do not know. */
export const dunningPlaceholderUnknownErrorDetailsSchema = z.object({
  unknown: z.array(z.string()),
});

export const DUNNING_ERROR_CODES = {
  DUNNING_NOT_DUNNABLE: 409,
  DUNNING_LEVEL_UNKNOWN: 422,
  DUNNING_DEADLINE_INVALID: 422,
  DUNNING_PLACEHOLDER_UNKNOWN: 422,
  DUNNING_PDF_FAILED: 502,
} as const;
