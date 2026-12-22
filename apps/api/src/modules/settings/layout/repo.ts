// Database access of the letterhead settings: one row per workspace, created with the first save.
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import type { Ctx } from '../../../kernel/index.ts';

export type LayoutRow = typeof schema.layoutSettings.$inferSelect;
export type LayoutValues = Pick<
  LayoutRow,
  | 'logoPosition'
  | 'accentColor'
  | 'font'
  | 'footerCompany'
  | 'footerContact'
  | 'footerBank'
  | 'returnAddressLine'
  | 'foldMarks'
  | 'paymentCode'
>;

export async function findLayout(ctx: Ctx): Promise<LayoutRow | null> {
  const table = schema.layoutSettings;
  const [row] = await ctx.db.select().from(table).where(eq(table.workspaceId, ctx.workspaceId));
  return row ?? null;
}

export async function saveLayout(ctx: Ctx, values: LayoutValues): Promise<void> {
  const table = schema.layoutSettings;
  await ctx.db
    .insert(table)
    .values({ ...values, workspaceId: ctx.workspaceId })
    .onConflictDoUpdate({
      target: table.workspaceId,
      set: { ...values, updatedAt: ctx.clock.now() },
    });
}
