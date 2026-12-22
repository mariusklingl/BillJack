// Tables of the assets module (docs/data-model.md §7a, R-AFA-01 … R-AFA-03). Only
// `apps/api/src/modules/assets` reads and writes them. An asset is made from an item of a
// finalized expense receipt; its depreciation is a set of `allocations` of kind `depreciation`
// (allocation module), each linked here. 🔒 Core fields never change; the terms only while no
// booking of the asset lies in a locked year; a disposal is written once; a link is never
// changed or deleted (guards in migration `assets_guards`).
import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { ASSET_DISPOSAL_KINDS, ASSET_METHODS } from '@billjack/contracts';
import { createdAt, id, tenantPolicy, updatedAt } from './_shared.ts';
import { allocations } from './allocation.ts';
import { categories } from './categories.ts';
import { users, workspaces } from './identity.ts';
import { invoices } from './invoices.ts';
import { receiptItems, receipts } from './receipts.ts';

/** Money in cents (integer). */
const cents = (name: string) => bigint(name, { mode: 'number' });

export const fixedAssets = pgTable(
  'fixed_assets',
  {
    id: id(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    // ── core fields: copied from the receipt item, never changed ──
    receiptId: uuid('receipt_id')
      .notNull()
      .references(() => receipts.id),
    receiptItemId: uuid('receipt_item_id')
      .notNull()
      .references(() => receiptItems.id),
    /** Acquisition costs = the gross amount of the item (R-AFA-01). */
    costCents: cents('cost_cents').notNull(),
    /** VAT printed on the item – information (R-BEL-04). */
    inputTaxCents: cents('input_tax_cents'),
    /** The private share of the item (R-BEL-10); never written off. */
    privateSharePct: integer('private_share_pct').notNull().default(0),
    privateCents: cents('private_cents').notNull().default(0),
    // ── terms: change only while no booking lies in a locked year ──
    name: text('name').notNull(),
    acquiredOn: date('acquired_on', { mode: 'string' }).notNull(),
    method: text('method', { enum: ASSET_METHODS }).notNull(),
    /** `null` for `gwg`, 12 for `one_year_digital`. */
    usefulLifeMonths: integer('useful_life_months'),
    /** The category the depreciation is booked on (an expense category). */
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id),
    note: text('note'),
    // ── disposal (R-AFA-03): written once ──
    disposedOn: date('disposed_on', { mode: 'string' }),
    disposalProceedsCents: cents('disposal_proceeds_cents'),
    /** Residual book value on the disposal day – an expense of that day. */
    disposalBookValueCents: cents('disposal_book_value_cents'),
    disposalNote: text('disposal_note'),
    /** How the asset left (R-AFA-03); `null` for disposals recorded before it was asked. */
    disposalKind: text('disposal_kind', { enum: ASSET_DISPOSAL_KINDS }),
    /** A sale: the invoice it was sold with – its payments go to the line of the disposal. */
    disposalInvoiceId: uuid('disposal_invoice_id').references(() => invoices.id),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // One asset per receipt item.
    uniqueIndex('fixed_assets_receipt_item_unique').on(t.workspaceId, t.receiptItemId),
    index('fixed_assets_workspace_receipt_idx').on(t.workspaceId, t.receiptId),
    index('fixed_assets_workspace_acquired_idx').on(t.workspaceId, t.acquiredOn),
    check('fixed_assets_method_check', sql`${t.method} in ('linear', 'gwg', 'one_year_digital')`),
    check(
      'fixed_assets_life_check',
      sql`(${t.method} = 'linear' and ${t.usefulLifeMonths} is not null and ${t.usefulLifeMonths} between 1 and 1200)
        or (${t.method} = 'gwg' and ${t.usefulLifeMonths} is null)
        or (${t.method} = 'one_year_digital' and ${t.usefulLifeMonths} is not null and ${t.usefulLifeMonths} = 12)`,
    ),
    check('fixed_assets_cost_check', sql`${t.costCents} > 0`),
    check(
      'fixed_assets_input_tax_check',
      sql`${t.inputTaxCents} is null or ${t.inputTaxCents} between 0 and ${t.costCents}`,
    ),
    check('fixed_assets_private_pct_check', sql`${t.privateSharePct} between 0 and 100`),
    check('fixed_assets_private_cents_check', sql`${t.privateCents} between 0 and ${t.costCents}`),
    check('fixed_assets_name_check', sql`length(${t.name}) between 1 and 200`),
    check(
      'fixed_assets_note_check',
      sql`${t.note} is null or length(${t.note}) between 1 and 1000`,
    ),
    // A disposal: day, proceeds and residual book value together, or none of them.
    check(
      'fixed_assets_disposal_check',
      sql`(${t.disposedOn} is null and ${t.disposalProceedsCents} is null
          and ${t.disposalBookValueCents} is null and ${t.disposalNote} is null)
        or (${t.disposedOn} is not null and ${t.disposalProceedsCents} is not null
          and ${t.disposalBookValueCents} is not null
          and ${t.disposalProceedsCents} >= 0 and ${t.disposalBookValueCents} >= 0
          and ${t.disposedOn} >= ${t.acquiredOn})`,
    ),
    // The kind only with a disposal; a withdrawal at 0 € names its reason; scrapping brings
    // nothing in; an invoice only for a sale, and once.
    check(
      'fixed_assets_disposal_kind_check',
      sql`${t.disposalKind} is null
        or (${t.disposalKind} in ('sale', 'withdrawal', 'scrapped') and ${t.disposedOn} is not null
          and (${t.disposalKind} <> 'scrapped' or ${t.disposalProceedsCents} = 0)
          and (${t.disposalKind} <> 'withdrawal' or ${t.disposalProceedsCents} > 0
            or ${t.disposalNote} is not null))`,
    ),
    check(
      'fixed_assets_disposal_invoice_check',
      sql`${t.disposalInvoiceId} is null or ${t.disposalKind} = 'sale'`,
    ),
    uniqueIndex('fixed_assets_disposal_invoice_unique')
      .on(t.workspaceId, t.disposalInvoiceId)
      .where(sql`${t.disposalInvoiceId} is not null`),
    check(
      'fixed_assets_disposal_note_check',
      sql`${t.disposalNote} is null or length(${t.disposalNote}) between 1 and 1000`,
    ),
    tenantPolicy(),
  ],
);

/** 🔒 Which depreciation allocation belongs to which asset and year. Insert only. */
export const fixedAssetBookings = pgTable(
  'fixed_asset_bookings',
  {
    id: id(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    assetId: uuid('asset_id')
      .notNull()
      .references(() => fixedAssets.id),
    allocationId: uuid('allocation_id')
      .notNull()
      .references(() => allocations.id),
    /** The year of the allocation's `recognized_on`. */
    taxYear: integer('tax_year').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('fixed_asset_bookings_allocation_unique').on(t.allocationId),
    index('fixed_asset_bookings_workspace_asset_idx').on(t.workspaceId, t.assetId),
    check('fixed_asset_bookings_year_check', sql`${t.taxYear} between 2000 and 2100`),
    tenantPolicy(),
  ],
);

export type FixedAssetRow = typeof fixedAssets.$inferSelect;
export type FixedAssetBookingRow = typeof fixedAssetBookings.$inferSelect;
