import { z } from 'zod';
import { idSchema, instantSchema } from '../common.ts';
import {
  mailArchiveStateSchema,
  mailEntityTypeSchema,
  mailFailureKindSchema,
  mailSecuritySchema,
} from '../mail.ts';
import { defineEvent } from './define.ts';

// Events of the delivery module. They carry IDs, counts and kinds – never
// addresses, subjects, texts, host names or anything of a password.

/** The mailbox was created or changed (`created`: it did not exist before). */
export const MailAccountSaved = defineEvent(
  'mail.account_saved',
  1,
  z.object({
    accountId: idSchema,
    created: z.boolean(),
    smtpSecurity: mailSecuritySchema,
    imapEnabled: z.boolean(),
    /** A new SMTP or IMAP password was stored. */
    secretChanged: z.boolean(),
  }),
);

/** A connection test ran; `ok` sets the mailbox to verified, otherwise it is not verified. */
export const MailAccountTested = defineEvent(
  'mail.account_tested',
  1,
  z.object({
    accountId: idSchema,
    ok: z.boolean(),
    smtpFailure: mailFailureKindSchema.nullable(),
    imapFailure: mailFailureKindSchema.nullable(),
  }),
);

/** A document was put into the queue (first sending or "send again"). */
export const MailQueued = defineEvent(
  'mail.queued',
  1,
  z.object({
    messageId: idSchema,
    entityType: mailEntityTypeSchema,
    entityId: idSchema,
    recipientCount: z.number().int().min(1),
    resendOfId: idSchema.nullable(),
  }),
);

/** An attempt failed and another one is scheduled. */
export const MailRetryScheduled = defineEvent(
  'mail.retry_scheduled',
  1,
  z.object({
    messageId: idSchema,
    entityType: mailEntityTypeSchema,
    entityId: idSchema,
    attempts: z.number().int().min(1),
    failure: mailFailureKindSchema,
    nextAttemptAt: instantSchema,
  }),
);

/** The server accepted the message; `archive` tells what became of the copy in "Gesendet". */
export const MailSent = defineEvent(
  'mail.sent',
  1,
  z.object({
    messageId: idSchema,
    entityType: mailEntityTypeSchema,
    entityId: idSchema,
    attempts: z.number().int().min(1),
    archive: mailArchiveStateSchema,
  }),
);

/** Sending gave up (a permanent refusal or the last attempt). */
export const MailFailed = defineEvent(
  'mail.failed',
  1,
  z.object({
    messageId: idSchema,
    entityType: mailEntityTypeSchema,
    entityId: idSchema,
    attempts: z.number().int().min(0),
    failure: mailFailureKindSchema,
  }),
);
