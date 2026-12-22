import { z } from 'zod';
import { dateSchema, idSchema } from '../common.ts';
import {
  intervalUnitSchema,
  recurringAutomationSchema,
  recurringErrorCodeSchema,
  recurringRunIssueSchema,
  recurringRunOutcomeSchema,
  recurringRunTriggerSchema,
} from '../recurring.ts';
import { defineEvent } from './define.ts';

// Events of the recurring invoices module. The invoice a run creates also
// raises the events of the invoices module (`invoice.draft_created`, `.finalized`) and, when it
// is sent, of the delivery module (`mail.queued`). No event carries names, numbers or texts.

/** A template was created (REC-02). */
export const RecurringTemplateCreated = defineEvent(
  'recurring.template_created',
  1,
  z.object({
    templateId: idSchema,
    contactId: idSchema,
    automation: recurringAutomationSchema,
    intervalUnit: intervalUnitSchema,
    intervalCount: z.number().int(),
    nextRunDate: dateSchema.nullable(),
  }),
);

/** Content, schedule or stage of a template changed; future runs only (R-ABO-07). */
export const RecurringTemplateUpdated = defineEvent(
  'recurring.template_updated',
  1,
  z.object({
    templateId: idSchema,
    automation: recurringAutomationSchema,
    nextRunDate: dateSchema.nullable(),
  }),
);

export const RecurringTemplatePaused = defineEvent(
  'recurring.template_paused',
  1,
  z.object({ templateId: idSchema }),
);

/**
 * Resumed; `nextRunDate` is the first date from today on – `null` when no date is left before the
 * end date, which is still ahead.
 */
export const RecurringTemplateResumed = defineEvent(
  'recurring.template_resumed',
  1,
  z.object({ templateId: idSchema, nextRunDate: dateSchema.nullable() }),
);

/** Ended by a person (`manual`) or because the end date was passed (`end_date`, R-ABO-08). */
export const RecurringTemplateEnded = defineEvent(
  'recurring.template_ended',
  1,
  z.object({ templateId: idSchema, reason: z.enum(['manual', 'end_date']) }),
);

/** Stage `remind`: a run waits for a person ("Erstellbereit"). */
export const RecurringRunDue = defineEvent(
  'recurring.run_due',
  1,
  z.object({
    runId: idSchema,
    templateId: idSchema,
    periodStart: dateSchema,
    caughtUp: z.boolean(),
    nextRunDate: dateSchema.nullable(),
  }),
);

/** A run created its invoice; `outcome` says how far it went, `issue` why it stopped earlier. */
export const RecurringRunCompleted = defineEvent(
  'recurring.run_completed',
  1,
  z.object({
    runId: idSchema,
    templateId: idSchema,
    periodStart: dateSchema,
    invoiceId: idSchema,
    outcome: recurringRunOutcomeSchema,
    issue: recurringRunIssueSchema.nullable(),
    errorCode: recurringErrorCodeSchema.nullable(),
    caughtUp: z.boolean(),
    trigger: recurringRunTriggerSchema,
    nextRunDate: dateSchema.nullable(),
  }),
);

/** A run could not create its invoice; it can be tried again. */
export const RecurringRunFailed = defineEvent(
  'recurring.run_failed',
  1,
  z.object({
    runId: idSchema,
    templateId: idSchema,
    periodStart: dateSchema,
    errorCode: recurringErrorCodeSchema,
    caughtUp: z.boolean(),
    trigger: recurringRunTriggerSchema,
    nextRunDate: dateSchema.nullable(),
  }),
);

/** A person decided the date of a waiting or failed run is not billed. */
export const RecurringRunSkipped = defineEvent(
  'recurring.run_skipped',
  1,
  z.object({ runId: idSchema, templateId: idSchema, periodStart: dateSchema }),
);

/** A person has seen what a run reported; it leaves the worklist. */
export const RecurringRunAcknowledged = defineEvent(
  'recurring.run_acknowledged',
  1,
  z.object({ runId: idSchema, templateId: idSchema }),
);
