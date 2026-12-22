// Table of the export module. Only `apps/api/src/modules/export` reads and
// writes it. A job is queued, runs, and ends done (with the archive as a stored file) or failed.
// 🔒 A finished job never changes its result: size, hash and counts stay; only the one-time
// download address and `downloaded_at` move (guards in migration `export_guards`). No DELETE.
import { EXPORT_FAILURES, EXPORT_KINDS, EXPORT_STATUSES } from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, instant, tenantPolicy, updatedAt } from './_shared.ts';
import { users, workspaces } from './identity.ts';
import { files } from './kernel.ts';

const list = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '));

export const exportJobs = pgTable(
  'export_jobs',
  {
    id: id(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    kind: text('kind', { enum: EXPORT_KINDS }).notNull(),
    /** The tax year of a `tax_year` export. */
    year: integer('year'),
    status: text('status', { enum: EXPORT_STATUSES }).notNull().default('queued'),
    failure: text('failure', { enum: EXPORT_FAILURES }),
    requestedBy: uuid('requested_by').references(() => users.id),
    startedAt: instant('started_at'),
    finishedAt: instant('finished_at'),
    expiresAt: instant('expires_at'),
    /** The archive; a stored file of the workspace. */
    fileId: uuid('file_id').references(() => files.id),
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    sha256: text('sha256'),
    tableCount: integer('table_count'),
    rowCount: integer('row_count'),
    fileCount: integer('file_count'),
    /** SHA-256 of the one-time download address (never the address itself). */
    ticketHash: text('ticket_hash'),
    /** The session the address is bound to. */
    ticketSessionId: uuid('ticket_session_id'),
    ticketExpiresAt: instant('ticket_expires_at'),
    downloadedAt: instant('downloaded_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('export_jobs_workspace_created_idx').on(t.workspaceId, t.createdAt),
    uniqueIndex('export_jobs_ticket_unique').on(t.ticketHash),
    check('export_jobs_kind_check', sql`${t.kind} in (${list(EXPORT_KINDS)})`),
    check('export_jobs_status_check', sql`${t.status} in (${list(EXPORT_STATUSES)})`),
    check(
      'export_jobs_failure_check',
      sql`(${t.status} = 'failed') = (${t.failure} is not null)
        and (${t.failure} is null or ${t.failure} in (${list(EXPORT_FAILURES)}))`,
    ),
    // A tax-year export names its year, the full export has none.
    check(
      'export_jobs_year_check',
      sql`(${t.kind} = 'tax_year' and ${t.year} is not null and ${t.year} between 2000 and 2100)
        or (${t.kind} = 'full' and ${t.year} is null)`,
    ),
    // A finished job has its archive, hash and counts; an unfinished one has none of them.
    check(
      'export_jobs_done_check',
      sql`(${t.status} = 'done'
          and ${t.fileId} is not null and ${t.sizeBytes} is not null and ${t.sizeBytes} >= 0
          and ${t.sha256} is not null and ${t.sha256} ~ '^[0-9a-f]{64}$'
          and ${t.tableCount} is not null and ${t.rowCount} is not null
          and ${t.fileCount} is not null and ${t.finishedAt} is not null
          and ${t.expiresAt} is not null)
        or (${t.status} <> 'done'
          and ${t.fileId} is null and ${t.sizeBytes} is null and ${t.sha256} is null
          and ${t.tableCount} is null and ${t.rowCount} is null and ${t.fileCount} is null)`,
    ),
    // A ticket has all three parts or none.
    check(
      'export_jobs_ticket_check',
      sql`(${t.ticketHash} is null and ${t.ticketSessionId} is null and ${t.ticketExpiresAt} is null)
        or (${t.ticketHash} is not null and ${t.ticketHash} ~ '^[0-9a-f]{64}$'
            and ${t.ticketSessionId} is not null and ${t.ticketExpiresAt} is not null)`,
    ),
    tenantPolicy(),
  ],
);
