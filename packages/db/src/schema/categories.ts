// Tables of the categories module (docs/data-model.md §3). Only
// `apps/api/src/modules/categories` reads and writes them. The EÜR form schema is no table: it
// lives as `euer-schema/<year>.json` in the repository.
import { CATEGORY_DIRECTIONS, CATEGORY_GROUPS } from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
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

const inList = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(', '));

export const categories = pgTable(
  'categories',
  {
    id: id(),
    workspaceId: workspaceId(),
    /** Stable key of a start category; `null` for a category of one's own. */
    key: text('key'),
    name: text('name').notNull(),
    description: text('description'),
    groupKey: text('group_key', { enum: CATEGORY_GROUPS }).notNull(),
    direction: text('direction', { enum: CATEGORY_DIRECTIONS }).notNull(),
    /** Stable internal position (`euer.ba.edv_laufend`), never a line or code (R-EUR-02). */
    euerPosition: text('euer_position'),
    euerPositionMemo: text('euer_position_memo'),
    allowsDirect: boolean('allows_direct').notNull().default(true),
    isRecurringDefault: boolean('is_recurring_default').notNull().default(false),
    defaultPrivateSharePct: integer('default_private_share_pct').notNull().default(0),
    requiredDetails: text('required_details')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    isSystem: boolean('is_system').notNull().default(false),
    sort: integer('sort').notNull().default(0),
    archivedAt: instant('archived_at'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('categories_workspace_key_unique').on(t.workspaceId, t.key),
    index('categories_workspace_sort_idx').on(t.workspaceId, t.sort, t.id),
    check('categories_direction_check', sql`${t.direction} in (${inList(CATEGORY_DIRECTIONS)})`),
    check('categories_group_check', sql`${t.groupKey} in (${inList(CATEGORY_GROUPS)})`),
    check(
      'categories_position_check',
      sql`(${t.direction} = 'neutral') = (${t.euerPosition} is null)`,
    ),
    check('categories_private_share_check', sql`${t.defaultPrivateSharePct} between 0 and 100`),
    check('categories_system_key_check', sql`not ${t.isSystem} or ${t.key} is not null`),
    tenantPolicy(),
  ],
);

/** A member's favourites (personal, not a setting of the workspace). */
export const categoryFavorites = pgTable(
  'category_favorites',
  {
    workspaceId: workspaceId(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.categoryId] }), tenantPolicy()],
);
