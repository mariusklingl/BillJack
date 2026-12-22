// Tables of dunning. Only `apps/api/src/modules/dunning` reads and writes them.
// `dunning_levels` are settings: replaced as a whole when the person saves. `dunning_notices` are
// letters: 🔒 written once with their amounts, texts and stored PDF; only `sent_at` is set once
// later. No update of anything else, no delete (migration `dunning_guards`).
import { sql } from 'drizzle-orm';
import {
  bigint,
  char,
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
import { files } from './kernel.ts';

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id);

const cents = (name: string) => bigint(name, { mode: 'number' });

export const dunningLevels = pgTable(
  'dunning_levels',
  {
    id: id(),
    workspaceId: workspaceId(),
    level: integer('level').notNull(),
    name: text('name').notNull(),
    daysAfterDue: integer('days_after_due').notNull(),
    subject: text('subject').notNull(),
    letterText: text('letter_text').notNull(),
    mailBody: text('mail_body').notNull(),
    /** A preset for the dialog; never applied by itself (R-MAHN-01). */
    feeCents: cents('fee_cents'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('dunning_levels_workspace_level_idx').on(t.workspaceId, t.level),
    check('dunning_levels_level_check', sql`${t.level} between 1 and 5`),
    check('dunning_levels_days_check', sql`${t.daysAfterDue} between 1 and 365`),
    check('dunning_levels_fee_check', sql`${t.feeCents} is null or ${t.feeCents} >= 0`),
    tenantPolicy(),
  ],
);

export const dunningNotices = pgTable(
  'dunning_notices',
  {
    id: id(),
    workspaceId: workspaceId(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id),
    contactId: uuid('contact_id').references(() => contacts.id),
    level: integer('level').notNull(),
    levelName: text('level_name').notNull(),
    noticeDate: date('notice_date', { mode: 'string' }).notNull(),
    /** Copied from the invoice when the letter was written. */
    invoiceNumber: text('invoice_number').notNull(),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    paymentDeadline: date('payment_deadline', { mode: 'string' }).notNull(),
    openCents: cents('open_cents').notNull(),
    feeCents: cents('fee_cents').notNull(),
    interestCents: cents('interest_cents').notNull(),
    totalCents: cents('total_cents').notNull(),
    subject: text('subject').notNull(),
    letterText: text('letter_text').notNull(),
    mailBody: text('mail_body').notNull(),
    /** `IssuerSnapshot` and `DocumentRecipient` as printed. */
    issuer: jsonb('issuer').notNull(),
    recipient: jsonb('recipient').notNull(),
    pdfFileId: uuid('pdf_file_id')
      .notNull()
      .references(() => files.id),
    pdfSha256: char('pdf_sha256', { length: 64 }).notNull(),
    sentAt: instant('sent_at'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index('dunning_notices_invoice_idx').on(t.workspaceId, t.invoiceId, t.level),
    check('dunning_notices_level_check', sql`${t.level} between 1 and 5`),
    check(
      'dunning_notices_amounts_check',
      sql`${t.openCents} > 0 and ${t.feeCents} >= 0 and ${t.interestCents} >= 0
        and ${t.totalCents} = ${t.openCents} + ${t.feeCents} + ${t.interestCents}`,
    ),
    check('dunning_notices_deadline_check', sql`${t.paymentDeadline} >= ${t.noticeDate}`),
    check('dunning_notices_sha_check', sql`${t.pdfSha256} ~ '^[0-9a-f]{64}$'`),
    tenantPolicy(),
  ],
);
