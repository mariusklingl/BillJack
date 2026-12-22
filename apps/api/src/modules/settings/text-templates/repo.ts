// Database access of the text templates. Every query filters by workspace.
import type { TextTemplateKind } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import type { Ctx } from '../../../kernel/index.ts';

export type TemplateRow = typeof schema.textTemplates.$inferSelect;

export interface TemplateValues {
  readonly kind: TextTemplateKind;
  readonly name: string;
  readonly subject: string | null;
  readonly body: string;
}

export async function listTemplateRows(ctx: Ctx, kind?: TextTemplateKind): Promise<TemplateRow[]> {
  const table = schema.textTemplates;
  const where = kind
    ? and(eq(table.workspaceId, ctx.workspaceId), eq(table.kind, kind))
    : eq(table.workspaceId, ctx.workspaceId);
  return ctx.db
    .select()
    .from(table)
    .where(where)
    .orderBy(asc(table.kind), asc(table.createdAt), asc(table.id));
}

export async function findTemplate(ctx: Ctx, id: string): Promise<TemplateRow | null> {
  const table = schema.textTemplates;
  const [row] = await ctx.db
    .select()
    .from(table)
    .where(and(eq(table.id, id), eq(table.workspaceId, ctx.workspaceId)));
  return row ?? null;
}

export async function findDefaultTemplate(
  ctx: Ctx,
  kind: TextTemplateKind,
): Promise<TemplateRow | null> {
  const table = schema.textTemplates;
  const [row] = await ctx.db
    .select()
    .from(table)
    .where(
      and(eq(table.workspaceId, ctx.workspaceId), eq(table.kind, kind), eq(table.isDefault, true)),
    );
  return row ?? null;
}

export async function insertTemplate(
  ctx: Ctx,
  values: TemplateValues,
  isDefault: boolean,
): Promise<TemplateRow> {
  const [row] = await ctx.db
    .insert(schema.textTemplates)
    .values({ ...values, isDefault, workspaceId: ctx.workspaceId })
    .returning();
  if (!row) throw new Error('text template not inserted');
  return row;
}

/** The starting texts of a workspace. A kind whose default exists already is left alone. */
export async function insertDefaultTemplate(ctx: Ctx, values: TemplateValues): Promise<void> {
  await ctx.db
    .insert(schema.textTemplates)
    .values({ ...values, isDefault: true, workspaceId: ctx.workspaceId })
    .onConflictDoNothing();
}

export async function updateTemplate(
  ctx: Ctx,
  id: string,
  values: Pick<TemplateValues, 'name' | 'subject' | 'body'>,
): Promise<void> {
  const table = schema.textTemplates;
  await ctx.db
    .update(table)
    .set({ ...values, updatedAt: ctx.clock.now() })
    .where(and(eq(table.id, id), eq(table.workspaceId, ctx.workspaceId)));
}

export async function deleteTemplate(ctx: Ctx, id: string): Promise<void> {
  const table = schema.textTemplates;
  await ctx.db.delete(table).where(and(eq(table.id, id), eq(table.workspaceId, ctx.workspaceId)));
}

/**
 * Locks all templates of a kind, in ID order. Two parallel changes of the default of one kind
 * wait for each other here, so exactly one default is left (unique index).
 */
export async function lockKind(ctx: Ctx, kind: TextTemplateKind): Promise<TemplateRow[]> {
  const table = schema.textTemplates;
  return ctx.db
    .select()
    .from(table)
    .where(and(eq(table.workspaceId, ctx.workspaceId), eq(table.kind, kind)))
    .orderBy(asc(table.id))
    .for('update');
}

/** Moves the mark: the other templates of the kind lose it, this one gets it. */
export async function moveDefault(ctx: Ctx, kind: TextTemplateKind, id: string): Promise<void> {
  const table = schema.textTemplates;
  const now = ctx.clock.now();
  await ctx.db
    .update(table)
    .set({ isDefault: false, updatedAt: now })
    .where(
      and(
        eq(table.workspaceId, ctx.workspaceId),
        eq(table.kind, kind),
        eq(table.isDefault, true),
        ne(table.id, id),
      ),
    );
  await ctx.db
    .update(table)
    .set({ isDefault: true, updatedAt: now })
    .where(and(eq(table.id, id), eq(table.workspaceId, ctx.workspaceId)));
}

/** The kinds that have at least one template. */
export async function kindsWithTemplates(ctx: Ctx): Promise<Set<TextTemplateKind>> {
  const table = schema.textTemplates;
  const rows = await ctx.db
    .selectDistinct({ kind: table.kind })
    .from(table)
    .where(eq(table.workspaceId, ctx.workspaceId));
  return new Set(rows.map((row) => row.kind));
}

export async function countOfKind(ctx: Ctx, kind: TextTemplateKind): Promise<number> {
  const table = schema.textTemplates;
  const [row] = await ctx.db
    .select({ count: sql<number>`count(*)::int` })
    .from(table)
    .where(and(eq(table.workspaceId, ctx.workspaceId), eq(table.kind, kind)));
  return row?.count ?? 0;
}
