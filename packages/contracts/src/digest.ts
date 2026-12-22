import { z } from 'zod';
import { instantSchema } from './common.ts';

// The weekly (or monthly) brief into one's own mailbox. A setting per person
// and workspace, off by default. The mail carries what the worklist ("Zu erledigen") shows the
// person – nothing of its own – and goes through the system mailer to the sign-in address only.

/** `weekly` on a chosen weekday, `monthly` on the first working day of the month. */
export const DIGEST_CADENCES = ['weekly', 'monthly'] as const;
export const digestCadenceSchema = z.enum(DIGEST_CADENCES);
export type DigestCadence = z.infer<typeof digestCadenceSchema>;

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export const digestWeekdaySchema = z.number().int().min(1).max(7);

export const DIGEST_RUN_STATUSES = ['sent', 'skipped_empty', 'failed'] as const;
export const digestRunStatusSchema = z.enum(DIGEST_RUN_STATUSES);
export type DigestRunStatus = z.infer<typeof digestRunStatusSchema>;

/** Why a run failed: no mail server is set up, or the server did not take the mail. */
export const DIGEST_FAILURES = ['mail_unavailable', 'delivery_failed'] as const;
export const digestFailureSchema = z.enum(DIGEST_FAILURES);
export type DigestFailure = z.infer<typeof digestFailureSchema>;

/** A failed run is tried again on the following days, this many times in all. */
export const MAX_DIGEST_ATTEMPTS = 3;

/** More entries than this are folded into "und N weitere". */
export const MAX_DIGEST_ENTRIES = 20;

/** A probe mail may be requested once a minute. */
export const DIGEST_PROBE_INTERVAL_SECONDS = 60;

/** `2027-W23` (ISO week) or `2027-06` (month). */
export const digestPeriodSchema = z
  .string()
  .regex(/^[0-9]{4}-(W(0[1-9]|[1-4][0-9]|5[0-3])|(0[1-9]|1[0-2]))$/);

/** What a person sets for themselves – the whole setting, sent as it is (`PUT`). */
export const digestSettingsInputSchema = z.strictObject({
  enabled: z.boolean(),
  cadence: digestCadenceSchema,
  /** Only used for `weekly`. */
  weekday: digestWeekdaySchema,
  /** `false`: counts and deadlines only – no names, numbers or amounts. */
  withAmounts: z.boolean(),
  /** `true`: a mail also when there is nothing to do. */
  sendEmpty: z.boolean(),
});
export type DigestSettingsInput = z.infer<typeof digestSettingsInputSchema>;

/** The defaults of a person who never touched the setting. */
export const DEFAULT_DIGEST_SETTINGS: DigestSettingsInput = {
  enabled: false,
  cadence: 'weekly',
  weekday: 1,
  withAmounts: false,
  sendEmpty: false,
};

export const digestLastRunSchema = z.object({
  period: digestPeriodSchema,
  status: digestRunStatusSchema,
  failure: digestFailureSchema.nullable(),
  ranAt: instantSchema,
});
export type DigestLastRun = z.infer<typeof digestLastRunSchema>;

/** `GET`/`PUT /digest/settings`. */
export const digestSettingsSchema = digestSettingsInputSchema.extend({
  /** `false`: no mail server is set up on this instance – the brief cannot be switched on. */
  mailAvailable: z.boolean(),
  lastRun: digestLastRunSchema.nullable(),
  /** `null` while the person never saved the setting. */
  updatedAt: instantSchema.nullable(),
});
export type DigestSettings = z.infer<typeof digestSettingsSchema>;

/** `POST /digest/probe` – the mail is queued; it arrives through the system mailer. */
export const digestProbeResponseSchema = z.object({ queued: z.literal(true) });
export type DigestProbeResponse = z.infer<typeof digestProbeResponseSchema>;

/** The module's own codes (the rate limit of the probe answers with the kernel's `RATE_LIMITED`). */
export const DIGEST_ERROR_CODES = ['DIGEST_MAIL_UNAVAILABLE'] as const;
export type DigestErrorCode = (typeof DIGEST_ERROR_CODES)[number];
