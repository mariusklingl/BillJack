// Table of the migration module. Only `apps/api/src/modules/migration` reads
// and writes it. One row per finished import run: the kind, the counts and the report of the
// lines (line number and reason – no content). 🔒 Append-only (guards in migration
// `migration_guards`): a run is a record of what was taken over.
import { IMPORT_KINDS } from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import { bigint, check, index, integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, tenantPolicy, updatedAt } from './_shared.ts';
import { users, workspaces } from './identity.ts';
import { files } from './kernel.ts';

const list = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '));

export const importRuns = pgTable(
  'import_runs',
  {
    id: id(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    kind: text('kind', { enum: IMPORT_KINDS }).notNull(),
    /** The file as it was uploaded (CSV or the old invoice's PDF); `null` for a number range. */
    fileId: uuid('file_id').references(() => files.id),
    /** The mapping the file was read with (`ImportMapping`); `null` without a CSV. */
    mapping: jsonb('mapping'),
    rowsTotal: integer('rows_total').notNull(),
    createdCount: integer('created_count').notNull(),
    duplicateCount: integer('duplicate_count').notNull(),
    invalidCount: integer('invalid_count').notNull(),
    /** Old invoices: gross sum of what was taken over. */
    sumCents: bigint('sum_cents', { mode: 'number' }),
    /** `ImportLine[]`: line, outcome and reason. */
    report: jsonb('report')
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('import_runs_workspace_created_idx').on(t.workspaceId, t.createdAt),
    check('import_runs_kind_check', sql`${t.kind} in (${list(IMPORT_KINDS)})`),
    check(
      'import_runs_counts_check',
      sql`${t.rowsTotal} >= 0 and ${t.createdCount} >= 0 and ${t.duplicateCount} >= 0
        and ${t.invalidCount} >= 0
        and ${t.createdCount} + ${t.duplicateCount} + ${t.invalidCount} = ${t.rowsTotal}`,
    ),
    tenantPolicy(),
  ],
);
