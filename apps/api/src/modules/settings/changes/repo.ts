// The only database access of the change log. The table is append-only (🔒): rows are added,
// never updated or deleted.
import type { SettingsArea } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { and, desc, eq, lt } from 'drizzle-orm';
import type { Ctx } from '../../../kernel/index.ts';

export interface ChangeRow {
  readonly id: string;
  readonly area: SettingsArea;
  readonly field: string;
  readonly oldValue: string | null;
  readonly newValue: string | null;
  readonly changedByName: string | null;
  readonly createdAt: Date;
}

export interface NewChange {
  readonly area: SettingsArea;
  readonly field: string;
  readonly oldValue: string | null;
  readonly newValue: string | null;
}

export async function insertChanges(ctx: Ctx, rows: readonly NewChange[]): Promise<void> {
  if (rows.length === 0) return;
  const changedBy = ctx.actor.kind === 'job' ? null : ctx.actor.userId;
  const now = ctx.clock.now();
  await ctx.db.insert(schema.settingsChanges).values(
    rows.map((row, index) => ({
      // Rising IDs: the entries of one save stay in the order they were written.
      id: uuidv7(now.getTime() + index),
      workspaceId: ctx.workspaceId,
      area: row.area,
      field: row.field,
      oldValue: row.oldValue,
      newValue: row.newValue,
      changedBy,
      createdAt: now,
    })),
  );
}

export async function listChanges(
  ctx: Ctx,
  options: { area: SettingsArea | undefined; after: string | undefined; limit: number },
): Promise<ChangeRow[]> {
  const table = schema.settingsChanges;
  const conditions = [eq(table.workspaceId, ctx.workspaceId)];
  if (options.area) conditions.push(eq(table.area, options.area));
  if (options.after) conditions.push(lt(table.id, options.after));
  // CONTRACT-GAP: the kernel offers no lookup of user names; only the name of the person who
  // made the change is read (the identity table has no row-level security).
  return ctx.db
    .select({
      id: table.id,
      area: table.area,
      field: table.field,
      oldValue: table.oldValue,
      newValue: table.newValue,
      changedByName: schema.users.name,
      createdAt: table.createdAt,
    })
    .from(table)
    .leftJoin(schema.users, eq(schema.users.id, table.changedBy))
    .where(and(...conditions))
    .orderBy(desc(table.id))
    .limit(options.limit);
}
