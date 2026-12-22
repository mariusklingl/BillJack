// Tables of the brief into one's own mailbox. Only
// `apps/api/src/modules/digest` reads and writes them.
// - `digest_settings`: one row per person and workspace, written by that person only. Off by
//   default (no row = off). `last_probe_at` holds the rate limit of the probe mail.
//   🔒 Person and workspace of a row never change; a row is never deleted (guards in migration
//   `digest_guards`).
// - `digest_runs`: one row per person, workspace and period – `UNIQUE(workspace, user, period)`
//   makes sure a brief is never sent twice, however often the job runs. 🔒 A `sent` or
//   `skipped_empty` run is final; a `failed` one may be tried again (up to
//   `MAX_DIGEST_ATTEMPTS`) and then becomes `sent`, `skipped_empty` or stays `failed`. No run
//   is ever deleted. A run holds no content and no address.
import {
  DIGEST_CADENCES,
  DIGEST_FAILURES,
  DIGEST_RUN_STATUSES,
  MAX_DIGEST_ATTEMPTS,
} from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, instant, tenantPolicy, updatedAt } from './_shared.ts';
import { users, workspaces } from './identity.ts';

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id);

const userId = () =>
  uuid('user_id')
    .notNull()
    .references(() => users.id);

const list = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '));

export const digestSettings = pgTable(
  'digest_settings',
  {
    id: id(),
    workspaceId: workspaceId(),
    userId: userId(),
    enabled: boolean('enabled').notNull().default(false),
    cadence: text('cadence', { enum: DIGEST_CADENCES }).notNull().default('weekly'),
    /** ISO weekday, 1 = Monday; only used for `weekly`. */
    weekday: smallint('weekday').notNull().default(1),
    withAmounts: boolean('with_amounts').notNull().default(false),
    sendEmpty: boolean('send_empty').notNull().default(false),
    /** When the person last asked for a probe mail (at most one a minute). */
    lastProbeAt: instant('last_probe_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('digest_settings_person_unique').on(t.workspaceId, t.userId),
    check('digest_settings_weekday_check', sql`${t.weekday} between 1 and 7`),
    check('digest_settings_cadence_check', sql`${t.cadence} in (${list(DIGEST_CADENCES)})`),
    tenantPolicy(),
  ],
);

export const digestRuns = pgTable(
  'digest_runs',
  {
    id: id(),
    workspaceId: workspaceId(),
    userId: userId(),
    /** `2027-W23` (ISO week) or `2027-06` (month). */
    period: text('period').notNull(),
    status: text('status', { enum: DIGEST_RUN_STATUSES }).notNull(),
    /** Why it failed; only with `failed`. */
    failure: text('failure', { enum: DIGEST_FAILURES }),
    /** How many open items the brief named; `null` when it failed before they were counted. */
    points: integer('points'),
    /** How often this period was tried (a failed run is tried again on the next days). */
    attempts: integer('attempts').notNull().default(1),
    ranAt: instant('ran_at').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('digest_runs_period_unique').on(t.workspaceId, t.userId, t.period),
    index('digest_runs_workspace_status_idx').on(t.workspaceId, t.status),
    check('digest_runs_status_check', sql`${t.status} in (${list(DIGEST_RUN_STATUSES)})`),
    check(
      'digest_runs_period_check',
      sql`${t.period} ~ '^[0-9]{4}-(W(0[1-9]|[1-4][0-9]|5[0-3])|(0[1-9]|1[0-2]))$'`,
    ),
    check(
      'digest_runs_attempts_check',
      sql`${t.attempts} between 1 and ${sql.raw(String(MAX_DIGEST_ATTEMPTS))}`,
    ),
    // A failure is named exactly when the run failed (both branches say "is not null").
    check(
      'digest_runs_failure_check',
      sql`(${t.status} = 'failed' and ${t.failure} is not null and ${t.failure} in (${list(DIGEST_FAILURES)}))
        or (${t.status} <> 'failed' and ${t.failure} is null)`,
    ),
    // sent: it counted its items (0 when "also an empty week" is on); skipped: nothing to do.
    check(
      'digest_runs_points_check',
      sql`(${t.status} = 'sent' and ${t.points} is not null and ${t.points} >= 0)
        or (${t.status} = 'skipped_empty' and ${t.points} is not null and ${t.points} = 0)
        or (${t.status} = 'failed' and (${t.points} is null or ${t.points} >= 0))`,
    ),
    tenantPolicy(),
  ],
);
