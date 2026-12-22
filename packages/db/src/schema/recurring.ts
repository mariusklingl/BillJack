// Tables of the recurring invoices module (docs/data-model.md §4). Only
// `apps/api/src/modules/recurring` reads and writes them.
// - `recurring_templates`: the "Abo" – content of the invoice, schedule and automation stage.
//   Never deleted (its runs and invoices point at it); an ended template never changes again.
// - `recurring_runs`: one row per scheduled date. `UNIQUE(template_id, period_start)` makes sure a
//   date is never billed twice (R-ABO-05), however often the job runs. 🔒 A run is never deleted;
//   once created or skipped, only the acknowledgement changes (and its invoice link drops when the
//   draft is discarded). The migration `recurring_guards` holds the triggers, the link from
//   `invoices.recurring_template_id` to the template and the "once per date" index on invoices.
import {
  INTERVAL_UNITS,
  RECURRING_AUTOMATIONS,
  RECURRING_MAX_INTERVAL_COUNT,
  RECURRING_RUN_ISSUES,
  RECURRING_RUN_OUTCOMES,
  RECURRING_RUN_STATUSES,
  RECURRING_RUN_TRIGGERS,
  RECURRING_TEMPLATE_STATUSES,
  SERVICE_PERIOD_RULES,
} from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, instant, tenantPolicy, updatedAt } from './_shared.ts';
import { contacts } from './contacts.ts';
import { users, workspaces } from './identity.ts';
import { invoices } from './invoices.ts';
import { mailMessages } from './mail.ts';

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id);

const list = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '));

export const recurringTemplates = pgTable(
  'recurring_templates',
  {
    id: id(),
    workspaceId: workspaceId(),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id),
    status: text('status', { enum: RECURRING_TEMPLATE_STATUSES }).notNull().default('active'),
    /** Counts up with every change (optimistic locking of the editor). */
    revision: integer('revision').notNull().default(1),
    /** `RecurringContent`: texts, items, payment term – everything but the dates. */
    content: jsonb('content').notNull(),

    intervalCount: integer('interval_count').notNull(),
    intervalUnit: text('interval_unit', { enum: INTERVAL_UNITS }).notNull(),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }),
    servicePeriodRule: text('service_period_rule', { enum: SERVICE_PERIOD_RULES })
      .notNull()
      .default('calendar_month'),
    /** R-ABO-03: `draft` by default, `finalize_and_send` only when chosen. */
    automation: text('automation', { enum: RECURRING_AUTOMATIONS }).notNull().default('draft'),
    /** The own mail of the stage "send"; both NULL: the default mail template of the workspace. */
    mailSubject: text('mail_subject'),
    mailBody: text('mail_body'),

    /** The next scheduled date; NULL once ended or after the last date before the end date. */
    nextRunDate: date('next_run_date', { mode: 'string' }),
    /** The scheduled date of the latest run. */
    lastPeriodStart: date('last_period_start', { mode: 'string' }),
    /** Total of one invoice, calculated from the content (list and recurring turnover). */
    grossCents: bigint('gross_cents', { mode: 'number' }).notNull(),
    /** The total converted to one month. */
    monthlyCents: bigint('monthly_cents', { mode: 'number' }).notNull(),
    /** Lower-case text the list searches in: recipient and subject. */
    searchText: text('search_text').notNull().default(''),
    pausedAt: instant('paused_at'),
    endedAt: instant('ended_at'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('recurring_templates_workspace_status_next_idx').on(
      t.workspaceId,
      t.status,
      t.nextRunDate,
      t.id,
    ),
    index('recurring_templates_workspace_contact_idx').on(t.workspaceId, t.contactId),
    check(
      'recurring_templates_status_check',
      sql`${t.status} in (${list(RECURRING_TEMPLATE_STATUSES)})`,
    ),
    check('recurring_templates_revision_check', sql`${t.revision} >= 1`),
    check(
      'recurring_templates_interval_check',
      sql`${t.intervalCount} between 1 and ${sql.raw(String(RECURRING_MAX_INTERVAL_COUNT))}
        and ${t.intervalUnit} in (${list(INTERVAL_UNITS)})`,
    ),
    check(
      'recurring_templates_rule_check',
      sql`${t.servicePeriodRule} in (${list(SERVICE_PERIOD_RULES)})
        and (${t.servicePeriodRule} in ('run_to_next', 'none') or ${t.intervalUnit} in ('month', 'year'))`,
    ),
    check(
      'recurring_templates_automation_check',
      sql`${t.automation} in (${list(RECURRING_AUTOMATIONS)})`,
    ),
    // A CHECK passes when its expression is NULL: every branch with a nullable column says first
    // that the column is there.
    check(
      'recurring_templates_end_check',
      sql`${t.endDate} is null or ${t.endDate} >= ${t.startDate}`,
    ),
    check(
      'recurring_templates_mail_check',
      sql`(${t.mailSubject} is null and ${t.mailBody} is null)
        or (${t.mailSubject} is not null and ${t.mailBody} is not null
            and ${t.mailSubject} !~ '[[:cntrl:]]' and char_length(${t.mailSubject}) between 1 and 200
            and char_length(${t.mailBody}) between 1 and 5000)`,
    ),
    check(
      'recurring_templates_next_check',
      sql`${t.nextRunDate} is null
        or (${t.nextRunDate} is not null and ${t.nextRunDate} >= ${t.startDate}
            and (${t.endDate} is null or ${t.nextRunDate} <= ${t.endDate}))`,
    ),
    // Each status has what belongs to it. An active template without a next date has billed its
    // last date and waits for its end date to pass (R-ABO-08).
    check(
      'recurring_templates_state_check',
      sql`(${t.status} = 'active' and ${t.pausedAt} is null and ${t.endedAt} is null
            and (${t.nextRunDate} is not null or ${t.endDate} is not null))
        or (${t.status} = 'paused' and ${t.pausedAt} is not null and ${t.endedAt} is null)
        or (${t.status} = 'ended' and ${t.endedAt} is not null and ${t.nextRunDate} is null)`,
    ),
    tenantPolicy(),
  ],
);

export const recurringRuns = pgTable(
  'recurring_runs',
  {
    id: id(),
    workspaceId: workspaceId(),
    templateId: uuid('template_id')
      .notNull()
      .references(() => recurringTemplates.id),
    /** The scheduled date this run bills – with the template the key of the run (R-ABO-05). */
    periodStart: date('period_start', { mode: 'string' }).notNull(),
    /** The service period on the invoice; both NULL with the rule `none`. */
    servicePeriodStart: date('service_period_start', { mode: 'string' }),
    servicePeriodEnd: date('service_period_end', { mode: 'string' }),
    status: text('status', { enum: RECURRING_RUN_STATUSES }).notNull().default('due'),
    outcome: text('outcome', { enum: RECURRING_RUN_OUTCOMES }),
    issue: text('issue', { enum: RECURRING_RUN_ISSUES }),
    /** Stable code only (`INVOICE_INCOMPLETE`), never a message. */
    errorCode: text('error_code'),
    /** R-ABO-06: made up later than planned. */
    caughtUp: boolean('caught_up').notNull().default(false),
    trigger: text('trigger', { enum: RECURRING_RUN_TRIGGERS }).notNull(),
    /** The invoice; set NULL when its draft is discarded (the run keeps its place). */
    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
    mailMessageId: uuid('mail_message_id').references(() => mailMessages.id),
    completedAt: instant('completed_at'),
    acknowledgedAt: instant('acknowledged_at'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('recurring_runs_template_period_unique').on(t.templateId, t.periodStart),
    index('recurring_runs_workspace_template_idx').on(t.workspaceId, t.templateId, t.periodStart),
    index('recurring_runs_workspace_status_idx').on(t.workspaceId, t.status),
    index('recurring_runs_invoice_idx').on(t.invoiceId),
    check('recurring_runs_status_check', sql`${t.status} in (${list(RECURRING_RUN_STATUSES)})`),
    check(
      'recurring_runs_outcome_check',
      sql`${t.outcome} is null or ${t.outcome} in (${list(RECURRING_RUN_OUTCOMES)})`,
    ),
    check(
      'recurring_runs_issue_check',
      sql`${t.issue} is null or ${t.issue} in (${list(RECURRING_RUN_ISSUES)})`,
    ),
    check('recurring_runs_trigger_check', sql`${t.trigger} in (${list(RECURRING_RUN_TRIGGERS)})`),
    check(
      'recurring_runs_error_code_check',
      sql`${t.errorCode} is null or ${t.errorCode} ~ '^[A-Z][A-Z0-9_]{0,63}$'`,
    ),
    check(
      'recurring_runs_period_check',
      sql`(${t.servicePeriodStart} is null and ${t.servicePeriodEnd} is null)
        or (${t.servicePeriodStart} is not null and ${t.servicePeriodEnd} is not null
            and ${t.servicePeriodStart} <= ${t.servicePeriodEnd})`,
    ),
    // Each status has exactly what belongs to it.
    check(
      'recurring_runs_state_check',
      sql`(${t.status} = 'due' and ${t.outcome} is null and ${t.issue} is null
            and ${t.errorCode} is null and ${t.invoiceId} is null and ${t.mailMessageId} is null
            and ${t.completedAt} is null)
        or (${t.status} = 'created' and ${t.outcome} is not null and ${t.completedAt} is not null
            and ((${t.issue} is null and ${t.errorCode} is null)
                 or (${t.issue} is not null and ${t.errorCode} is not null)))
        or (${t.status} = 'failed' and ${t.errorCode} is not null and ${t.outcome} is null
            and ${t.issue} is null and ${t.invoiceId} is null and ${t.mailMessageId} is null
            and ${t.completedAt} is not null)
        or (${t.status} = 'skipped' and ${t.outcome} is null and ${t.issue} is null
            and ${t.invoiceId} is null and ${t.mailMessageId} is null
            and ${t.completedAt} is not null)`,
    ),
    // A queued mail and the outcome `queued` come together.
    check(
      'recurring_runs_mail_check',
      sql`(${t.mailMessageId} is null and (${t.outcome} is null or ${t.outcome} <> 'queued'))
        or (${t.mailMessageId} is not null and ${t.outcome} is not null and ${t.outcome} = 'queued')`,
    ),
    tenantPolicy(),
  ],
);
