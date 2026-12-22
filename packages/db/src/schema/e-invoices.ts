// The e-invoice of a finalized invoice (INV-20). Only the invoices module reads
// and writes it. 🔒 Written once – the XML is stored as a file with its hash and never calculated
// again; no update, no delete (migration `e_invoices_guards`).
import { sql } from 'drizzle-orm';
import { char, check, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, tenantPolicy } from './_shared.ts';
import { users, workspaces } from './identity.ts';
import { invoices } from './invoices.ts';
import { files } from './kernel.ts';

export const invoiceEInvoices = pgTable(
  'invoice_e_invoices',
  {
    id: id(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id),
    /** `xrechnung_cii` – XRechnung as UN/CEFACT CII. */
    format: text('format').notNull(),
    /** The version of the format the XML follows, e.g. `3.0`. */
    formatVersion: text('format_version').notNull(),
    fileId: uuid('file_id')
      .notNull()
      .references(() => files.id),
    sha256: char('sha256', { length: 64 }).notNull(),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('invoice_e_invoices_invoice_format_idx').on(t.workspaceId, t.invoiceId, t.format),
    check('invoice_e_invoices_format_check', sql`${t.format} in ('xrechnung_cii')`),
    check('invoice_e_invoices_sha_check', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    tenantPolicy(),
  ],
);
