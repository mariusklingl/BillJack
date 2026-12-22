// The only place of the migration module with queries: `import_runs`. Append-only (guard in the
// database): a run is a record of what was taken over. Every query names the workspace first.
import type { ImportKind, ImportLine, ImportMapping } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { desc, eq } from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';

const table = schema.importRuns;
export type RunRow = typeof table.$inferSelect;

export interface RunValues {
  readonly kind: ImportKind;
  readonly fileId: string | null;
  readonly mapping: ImportMapping | null;
  readonly rowsTotal: number;
  readonly createdCount: number;
  readonly duplicateCount: number;
  readonly invalidCount: number;
  readonly sumCents: number | null;
  readonly report: readonly ImportLine[];
}

export async function insertRun(ctx: Ctx, values: RunValues): Promise<RunRow> {
  const actor = ctx.actor;
  const [row] = await ctx.db
    .insert(table)
    .values({
      id: uuidv7(ctx.clock.now().getTime()),
      workspaceId: ctx.workspaceId,
      kind: values.kind,
      fileId: values.fileId,
      mapping: values.mapping,
      rowsTotal: values.rowsTotal,
      createdCount: values.createdCount,
      duplicateCount: values.duplicateCount,
      invalidCount: values.invalidCount,
      sumCents: values.sumCents,
      report: [...values.report],
      createdBy: actor.kind === 'user' ? actor.userId : null,
    })
    .returning();
  if (!row) throw new Error('Import run was not recorded');
  return row;
}

/** The newest runs, without their reports (those can be long). */
export function listRuns(ctx: Ctx, limit: number) {
  return ctx.db
    .select({
      id: table.id,
      kind: table.kind,
      rowsTotal: table.rowsTotal,
      createdCount: table.createdCount,
      duplicateCount: table.duplicateCount,
      invalidCount: table.invalidCount,
      sumCents: table.sumCents,
      fileId: table.fileId,
      createdAt: table.createdAt,
    })
    .from(table)
    .where(eq(table.workspaceId, ctx.workspaceId))
    .orderBy(desc(table.createdAt), desc(table.id))
    .limit(limit);
}
