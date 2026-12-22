// Tables of the tax-reserve module (R-RES-01, R-FRIST-02). Only
// `apps/api/src/modules/tax-reserve` reads and writes them. The reserve itself is never stored:
// it is computed from the EÜR on every request and is no booking. 🔒 Both tables are append-only
// (guards in migration `tax_reserve_guards`): a changed setting or notice is a new row, the
// newest one applies – the history stays as it was entered.
import { sql } from 'drizzle-orm';
import { boolean, check, date, index, integer, pgTable, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, tenantPolicy, updatedAt } from './_shared.ts';
import { users, workspaces } from './identity.ts';

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id);

/** The switch and the user's own rate as a time series; no default rate. */
export const taxReserveSettings = pgTable(
  'tax_reserve_settings',
  {
    id: id(),
    workspaceId: workspaceId(),
    enabled: boolean('enabled').notNull(),
    /** Hundredths of a percent (3000 = 30,00 %); `null` until a rate was entered. */
    rateBp: integer('rate_bp'),
    validFrom: date('valid_from', { mode: 'string' }).notNull(),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('tax_reserve_settings_workspace_idx').on(t.workspaceId, t.validFrom, t.createdAt),
    check(
      'tax_reserve_settings_rate_check',
      sql`${t.rateBp} is null or (${t.rateBp} is not null and ${t.rateBp} between 0 and 10000)`,
    ),
    check('tax_reserve_settings_enabled_check', sql`not ${t.enabled} or ${t.rateBp} is not null`),
    tenantPolicy(),
  ],
);

/** A prepayment notice of the tax office as the user entered it: four quarters in cents. */
export const taxPrepaymentNotices = pgTable(
  'tax_prepayment_notices',
  {
    id: id(),
    workspaceId: workspaceId(),
    taxYear: integer('tax_year').notNull(),
    q1Cents: integer('q1_cents').notNull(),
    q2Cents: integer('q2_cents').notNull(),
    q3Cents: integer('q3_cents').notNull(),
    q4Cents: integer('q4_cents').notNull(),
    noticeDate: date('notice_date', { mode: 'string' }),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('tax_prepayment_notices_workspace_year_idx').on(t.workspaceId, t.taxYear, t.createdAt),
    check('tax_prepayment_notices_year_check', sql`${t.taxYear} between 2020 and 2100`),
    check(
      'tax_prepayment_notices_amounts_check',
      sql`${t.q1Cents} >= 0 and ${t.q2Cents} >= 0 and ${t.q3Cents} >= 0 and ${t.q4Cents} >= 0`,
    ),
    tenantPolicy(),
  ],
);
