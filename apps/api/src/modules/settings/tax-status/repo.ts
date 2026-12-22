// Database access of the tax status series. The table is append-only (🔒): rows are added only.
import { schema, uuidv7 } from '@billjack/db';
import { asc, eq } from 'drizzle-orm';
import type { Ctx } from '../../../kernel/index.ts';

export interface TaxPeriodRow {
  readonly id: string;
  readonly validFrom: string;
  readonly regime: 'small_business' | 'standard';
  readonly isFoundingYear: boolean;
  readonly incomeType: 'trade' | 'freelance';
  readonly reason: string;
  readonly createdAt: Date;
  readonly createdByName: string | null;
}

export async function listPeriods(ctx: Ctx): Promise<TaxPeriodRow[]> {
  const table = schema.taxStatusPeriods;
  // CONTRACT-GAP: the kernel offers no lookup of user names; only the name of the person who
  // recorded the entry is read (the identity table has no row-level security).
  return ctx.db
    .select({
      id: table.id,
      validFrom: table.validFrom,
      regime: table.regime,
      isFoundingYear: table.isFoundingYear,
      incomeType: table.incomeType,
      reason: table.reason,
      createdAt: table.createdAt,
      createdByName: schema.users.name,
    })
    .from(table)
    .leftJoin(schema.users, eq(schema.users.id, table.createdBy))
    .where(eq(table.workspaceId, ctx.workspaceId))
    .orderBy(asc(table.validFrom), asc(table.id));
}

export interface NewPeriod {
  readonly validFrom: string;
  readonly regime: 'small_business' | 'standard';
  readonly isFoundingYear: boolean;
  readonly incomeType: 'trade' | 'freelance';
  readonly reason: string;
}

/**
 * Adds an entry. Of two entries with the same start the larger ID counts (R-KU-03), so the new
 * ID must be larger than every existing one – also when both are written within one millisecond.
 */
export async function insertPeriod(
  ctx: Ctx,
  period: NewPeriod,
  existingIds: readonly string[],
): Promise<string> {
  const now = ctx.clock.now();
  const newest = existingIds.reduce((max, id) => (id > max ? id : max), '');
  let millis = now.getTime();
  let id = uuidv7(millis);
  while (id <= newest) {
    millis += 1;
    id = uuidv7(millis);
  }
  await ctx.db.insert(schema.taxStatusPeriods).values({
    ...period,
    id,
    workspaceId: ctx.workspaceId,
    createdBy: ctx.actor.kind === 'job' ? null : ctx.actor.userId,
    createdAt: now,
  });
  return id;
}
