// Reads of the identity tables the kernel needs to open a unit of work. These tables carry no
// row-level security (sign-in happens before a workspace is known), so only the kernel reads them.
import type { WorkspaceRole } from '@billjack/contracts';
import { schema, type DbOrTx } from '@billjack/db';
import { and, eq, isNull } from 'drizzle-orm';

export interface WorkspaceInfo {
  readonly id: string;
  readonly timezone: string;
  readonly disabled: boolean;
}

export async function loadWorkspace(
  db: DbOrTx,
  workspaceId: string,
): Promise<WorkspaceInfo | null> {
  const [row] = await db
    .select({
      id: schema.workspaces.id,
      timezone: schema.workspaces.timezone,
      disabledAt: schema.workspaces.disabledAt,
    })
    .from(schema.workspaces)
    .where(eq(schema.workspaces.id, workspaceId))
    .limit(1);
  return row ? { id: row.id, timezone: row.timezone, disabled: row.disabledAt !== null } : null;
}

export interface Membership extends WorkspaceInfo {
  readonly role: WorkspaceRole;
}

/** The user's membership in the workspace, with the workspace's lock state and time zone. */
export async function loadMembership(
  db: DbOrTx,
  workspaceId: string,
  userId: string,
): Promise<Membership | null> {
  const [row] = await db
    .select({
      id: schema.workspaces.id,
      timezone: schema.workspaces.timezone,
      disabledAt: schema.workspaces.disabledAt,
      role: schema.workspaceMembers.role,
    })
    .from(schema.workspaceMembers)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.workspaceMembers.workspaceId))
    .where(
      and(
        eq(schema.workspaceMembers.workspaceId, workspaceId),
        eq(schema.workspaceMembers.userId, userId),
      ),
    )
    .limit(1);
  if (!row) return null;
  return { id: row.id, timezone: row.timezone, disabled: row.disabledAt !== null, role: row.role };
}

/** IDs of all workspaces that are not locked – targets of workspace cron jobs. */
export async function listActiveWorkspaceIds(db: DbOrTx): Promise<string[]> {
  const rows = await db
    .select({ id: schema.workspaces.id })
    .from(schema.workspaces)
    .where(isNull(schema.workspaces.disabledAt))
    .orderBy(schema.workspaces.id);
  return rows.map((row) => row.id);
}
