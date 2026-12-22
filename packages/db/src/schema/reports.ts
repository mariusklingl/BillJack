// Tables of the reports module (docs/data-model.md §7). Only
// `apps/api/src/modules/reports` reads and writes them. The EÜR itself is never stored – it is
// computed from the allocations. 🔒 A snapshot is the frozen EÜR of a closed year (R-EUR-07):
// written once, together with the year lock of the allocation module, and never changed or
// deleted (guards in migration `reports_guards`).
import { sql } from 'drizzle-orm';
import { check, date, integer, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, instant, tenantPolicy, updatedAt } from './_shared.ts';
import { users, workspaces } from './identity.ts';
import { files } from './kernel.ts';

export const euerSnapshots = pgTable(
  'euer_snapshots',
  {
    id: id(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    taxYear: integer('tax_year').notNull(),
    generatedAt: instant('generated_at').notNull(),
    /** `euerSnapshotPayloadSchema` of the contract: the report and every entry of its lines. */
    payload: jsonb('payload').notNull(),
    /** SHA-256 of the canonical JSON of `payload` – detects a changed copy. */
    payloadSha256: text('payload_sha256').notNull(),
    /** The EÜR as PDF at the moment of closing. */
    pdfFileId: uuid('pdf_file_id')
      .notNull()
      .references(() => files.id),
    note: text('note'),
    createdBy: uuid('created_by').references(() => users.id),
    /** R-GOBD-04: values of the EÜR and closings are kept 10 years after the end of the year. */
    retentionClass: text('retention_class').notNull().default('euer'),
    retainUntil: date('retain_until', { mode: 'string' }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // One snapshot per year: a closed year is never closed again.
    uniqueIndex('euer_snapshots_workspace_year_unique').on(t.workspaceId, t.taxYear),
    check('euer_snapshots_year_check', sql`${t.taxYear} between 2000 and 2100`),
    check('euer_snapshots_payload_check', sql`jsonb_typeof(${t.payload}) = 'object'`),
    check('euer_snapshots_sha_check', sql`${t.payloadSha256} ~ '^[0-9a-f]{64}$'`),
    check(
      'euer_snapshots_note_check',
      sql`${t.note} is null or length(${t.note}) between 1 and 1000`,
    ),
    check('euer_snapshots_retention_check', sql`${t.retentionClass} = 'euer'`),
    check(
      'euer_snapshots_retain_check',
      sql`${t.retainUntil} >= make_date(${t.taxYear} + 10, 12, 31)`,
    ),
    tenantPolicy(),
  ],
);
