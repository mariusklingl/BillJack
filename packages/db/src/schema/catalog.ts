// Table of the catalog module (docs/data-model.md §3). Only `apps/api/src/modules/catalog`
// reads and writes it. Products are archived, never deleted (PRD-04).
import { PRODUCT_KINDS } from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import { bigint, check, index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, instant, tenantPolicy, updatedAt } from './_shared.ts';
import { users, workspaces } from './identity.ts';

export const products = pgTable(
  'products',
  {
    id: id(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    /** Article number: from the range `product`, set by hand, or none. */
    number: text('number'),
    kind: text('kind', { enum: PRODUCT_KINDS }).notNull(),
    name: text('name').notNull(),
    description: text('description'),
    /** The label of a unit, as text: removing a unit never changes a product (SET-07). */
    unit: text('unit'),
    /** Sales price per unit in cents (R-GELD-01). */
    priceCents: bigint('price_cents', { mode: 'number' }).notNull(),
    internalNote: text('internal_note'),
    /** Lower-case text the list searches in: name, number, description. */
    searchText: text('search_text').notNull().default(''),
    archivedAt: instant('archived_at'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('products_workspace_number_unique').on(t.workspaceId, t.number),
    index('products_workspace_name_idx').on(t.workspaceId, t.name, t.id),
    check('products_kind_check', sql`${t.kind} in ('service', 'article')`),
    check('products_price_check', sql`${t.priceCents} >= 0`),
    tenantPolicy(),
  ],
);
