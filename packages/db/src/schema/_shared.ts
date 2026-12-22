// Building blocks every schema file uses. Conventions: docs/data-model.md §1.
import { sql } from 'drizzle-orm';
import { pgPolicy, pgRole, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from '../id.ts';
import { DB_ROLES } from '../roles.ts';

/** The role API and worker connect as. Created by infra/postgres/init, not by migrations. */
export const appRole = pgRole(DB_ROLES.app).existing();

/** Primary key: UUIDv7, generated in the application. */
export const id = () => uuid('id').primaryKey().$defaultFn(uuidv7);

/** Point in time, always stored with time zone (UTC). */
export const instant = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const createdAt = () => instant('created_at').notNull().defaultNow();

export const updatedAt = () =>
  instant('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdateFn(() => new Date());

/**
 * The workspace of the current transaction. The kernel sets it with
 * `SET LOCAL app.workspace_id = …` when it builds the `Ctx`. Unset or empty means NULL,
 * so a query without workspace context sees no rows at all.
 */
export const currentWorkspaceId = sql`nullif(current_setting('app.workspace_id', true), '')::uuid`;

/**
 * Row-level security for a table with a `workspace_id` column (docs/security.md §4):
 * the app role reads and writes rows of the current workspace only.
 * Every table that holds workspace data MUST carry this policy.
 */
export const tenantPolicy = () =>
  pgPolicy('tenant_isolation', {
    as: 'permissive',
    for: 'all',
    to: appRole,
    using: sql`workspace_id = ${currentWorkspaceId}`,
    withCheck: sql`workspace_id = ${currentWorkspaceId}`,
  });

/**
 * Like `tenantPolicy`, plus access for the kernel's system scope
 * (`SET LOCAL app.scope = 'system'`). Only for kernel tables a background process must read
 * across workspaces (event dispatcher). Never for tables of a domain module.
 */
export const tenantOrSystemPolicy = () =>
  pgPolicy('tenant_or_system', {
    as: 'permissive',
    for: 'all',
    to: appRole,
    using: sql`workspace_id = ${currentWorkspaceId} or current_setting('app.scope', true) = 'system'`,
    withCheck: sql`workspace_id = ${currentWorkspaceId} or current_setting('app.scope', true) = 'system'`,
  });
