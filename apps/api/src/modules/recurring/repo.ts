// The only place with database access of the recurring module. Every query filters by the
// workspace of the context; row-level security is the second line.
import type { RecurringListTab } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, or, sql, type SQL } from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';

const { recurringTemplates: templates, recurringRuns: runs } = schema;

export type TemplateRow = typeof templates.$inferSelect;
export type TemplateValues = Omit<
  typeof templates.$inferInsert,
  'id' | 'workspaceId' | 'createdAt' | 'updatedAt' | 'createdBy'
>;
export type RunRow = typeof runs.$inferSelect;
export type RunValues = Partial<
  Omit<
    typeof runs.$inferInsert,
    'id' | 'workspaceId' | 'templateId' | 'periodStart' | 'createdAt' | 'createdBy'
  >
>;

const createdBy = (ctx: Ctx): string | null => (ctx.actor.kind === 'job' ? null : ctx.actor.userId);

// ── templates ───────────────────────────────────────────────────────────────────────────────

export async function insertTemplate(ctx: Ctx, values: TemplateValues): Promise<string> {
  const [row] = await ctx.db
    .insert(templates)
    .values({ ...values, workspaceId: ctx.workspaceId, createdBy: createdBy(ctx) })
    .returning({ id: templates.id });
  if (!row) throw new Error('Template was not inserted');
  return row.id;
}

/**
 * The template; `lock: 'wait'` holds it for this transaction, `lock: 'skip'` gives `null` when
 * another transaction holds it (the job: `FOR UPDATE SKIP LOCKED`).
 */
export async function findTemplate(
  ctx: Ctx,
  id: string,
  lock: 'none' | 'wait' | 'skip' = 'none',
): Promise<TemplateRow | null> {
  const query = ctx.db
    .select()
    .from(templates)
    .where(and(eq(templates.workspaceId, ctx.workspaceId), eq(templates.id, id)));
  const rows =
    lock === 'wait'
      ? await query.for('update')
      : lock === 'skip'
        ? await query.for('update', { skipLocked: true })
        : await query;
  return rows[0] ?? null;
}

export async function updateTemplate(
  ctx: Ctx,
  id: string,
  values: Partial<TemplateValues>,
): Promise<void> {
  await ctx.db
    .update(templates)
    .set(values)
    .where(and(eq(templates.workspaceId, ctx.workspaceId), eq(templates.id, id)));
}

/**
 * Active templates with a date due on or before `today`, or past their end date after the last
 * date (the hourly job).
 */
export async function dueTemplateIds(ctx: Ctx, today: string): Promise<string[]> {
  const rows = await ctx.db
    .select({ id: templates.id })
    .from(templates)
    .where(
      and(
        eq(templates.workspaceId, ctx.workspaceId),
        eq(templates.status, 'active'),
        or(
          lte(templates.nextRunDate, today),
          and(isNull(templates.nextRunDate), lt(templates.endDate, today)),
        ),
      ),
    )
    .orderBy(asc(templates.nextRunDate), asc(templates.id));
  return rows.map((row) => row.id);
}

/** Active templates whose next date lies from `from` to `to` (both inclusive), earliest first. */
export async function upcomingTemplates(
  ctx: Ctx,
  from: string,
  to: string,
  limit: number,
): Promise<TemplateRow[]> {
  return ctx.db
    .select()
    .from(templates)
    .where(
      and(
        eq(templates.workspaceId, ctx.workspaceId),
        eq(templates.status, 'active'),
        gte(templates.nextRunDate, from),
        lte(templates.nextRunDate, to),
      ),
    )
    .orderBy(asc(templates.nextRunDate), asc(templates.id))
    .limit(limit);
}

/** `like` patterns: the user's words are searched for literally. */
const escapeLike = (word: string): string => word.replace(/[\\%_]/g, (char) => `\\${char}`);

const dueCountSql = sql<number>`(select count(*)::int from ${runs}
  where ${runs.workspaceId} = ${templates.workspaceId} and ${runs.templateId} = ${templates.id}
    and ${runs.status} = 'due')`;

/** What a person should look at: failed, stopped early or made up – and not acknowledged. */
const attentionCondition = sql`(${runs.status} = 'failed'
  or (${runs.status} = 'created' and ${runs.acknowledgedAt} is null
      and (${runs.issue} is not null or ${runs.caughtUp}))
  or (${runs.status} = 'skipped' and ${runs.errorCode} is not null
      and ${runs.acknowledgedAt} is null))`;

const attentionCountSql = sql<number>`(select count(*)::int from ${runs}
  where ${runs.workspaceId} = ${templates.workspaceId} and ${runs.templateId} = ${templates.id}
    and ${attentionCondition})`;

export interface ListFilter {
  readonly words: readonly string[];
  readonly contactId?: string | undefined;
}

function filterConditions(ctx: Ctx, filter: ListFilter): SQL[] {
  const conditions: SQL[] = [eq(templates.workspaceId, ctx.workspaceId)];
  if (filter.contactId) conditions.push(eq(templates.contactId, filter.contactId));
  for (const word of filter.words) {
    conditions.push(sql`${templates.searchText} like ${`%${escapeLike(word)}%`} escape '\\'`);
  }
  return conditions;
}

function tabCondition(tab: RecurringListTab): SQL | undefined {
  switch (tab) {
    case 'all':
      return undefined;
    case 'due':
      return sql`${dueCountSql} > 0`;
    default:
      return eq(templates.status, tab);
  }
}

/** Ended templates last, then the earliest next date first. */
const sortValueSql = sql<string>`(case when ${templates.status} = 'ended' then '1' else '0' end)
  || '|' || coalesce(${templates.nextRunDate}::text, '9999-12-31')`;

export interface PageCursor {
  readonly value: string;
  readonly id: string;
}

export async function listRows(
  ctx: Ctx,
  filter: ListFilter,
  tab: RecurringListTab,
  cursor: PageCursor | null,
  limit: number,
) {
  const conditions = filterConditions(ctx, filter);
  const byTab = tabCondition(tab);
  if (byTab) conditions.push(byTab);
  if (cursor)
    conditions.push(
      sql`(${sortValueSql}, ${templates.id}) > (${cursor.value}, ${cursor.id}::uuid)`,
    );
  return ctx.db
    .select({
      row: templates,
      sortValue: sortValueSql,
      dueCount: dueCountSql,
      attentionCount: attentionCountSql,
    })
    .from(templates)
    .where(and(...conditions))
    .orderBy(sortValueSql, asc(templates.id))
    .limit(limit);
}

export async function summary(ctx: Ctx, filter: ListFilter) {
  const [row] = await ctx.db
    .select({
      all: sql<number>`count(*)::int`,
      active: sql<number>`count(*) filter (where ${templates.status} = 'active')::int`,
      paused: sql<number>`count(*) filter (where ${templates.status} = 'paused')::int`,
      ended: sql<number>`count(*) filter (where ${templates.status} = 'ended')::int`,
      due: sql<number>`count(*) filter (where ${dueCountSql} > 0)::int`,
      monthlyCents: sql<string>`coalesce(sum(${templates.monthlyCents})
        filter (where ${templates.status} = 'active'), 0)::text`,
    })
    .from(templates)
    .where(and(...filterConditions(ctx, filter)));
  return {
    counts: {
      all: row?.all ?? 0,
      active: row?.active ?? 0,
      paused: row?.paused ?? 0,
      due: row?.due ?? 0,
      ended: row?.ended ?? 0,
    },
    monthlyCents: Number(row?.monthlyCents ?? '0'),
  };
}

/** Active templates whose next date already lies in the past: more was due than one run made up. */
export async function backlogTemplateIds(ctx: Ctx, today: string): Promise<string[]> {
  const rows = await ctx.db
    .select({ id: templates.id })
    .from(templates)
    .where(
      and(
        eq(templates.workspaceId, ctx.workspaceId),
        eq(templates.status, 'active'),
        sql`${templates.nextRunDate} < ${today}`,
      ),
    )
    .orderBy(asc(templates.nextRunDate), asc(templates.id));
  return rows.map((row) => row.id);
}

// ── runs ────────────────────────────────────────────────────────────────────────────────────

export interface RunClaim {
  readonly templateId: string;
  readonly periodStart: string;
  readonly servicePeriodStart: string | null;
  readonly servicePeriodEnd: string | null;
  readonly caughtUp: boolean;
  readonly trigger: 'schedule' | 'manual';
}

/**
 * Claims a scheduled date (R-ABO-05): inserts its run as `due`, or answers `null` when the date
 * has a run already – whoever claimed it first does the work.
 */
export async function claimRun(ctx: Ctx, claim: RunClaim): Promise<RunRow | null> {
  const [row] = await ctx.db
    .insert(runs)
    .values({ ...claim, workspaceId: ctx.workspaceId, status: 'due', createdBy: createdBy(ctx) })
    .onConflictDoNothing({ target: [runs.templateId, runs.periodStart] })
    .returning();
  return row ?? null;
}

export async function findRun(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<RunRow | null> {
  const query = ctx.db
    .select()
    .from(runs)
    .where(and(eq(runs.workspaceId, ctx.workspaceId), eq(runs.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

export async function updateRun(ctx: Ctx, id: string, values: RunValues): Promise<void> {
  await ctx.db
    .update(runs)
    .set(values)
    .where(and(eq(runs.workspaceId, ctx.workspaceId), eq(runs.id, id)));
}

/** The oldest run of the template that waits for a person (stage `remind`). */
export async function oldestDueRun(ctx: Ctx, templateId: string): Promise<RunRow | null> {
  const [row] = await ctx.db
    .select()
    .from(runs)
    .where(
      and(
        eq(runs.workspaceId, ctx.workspaceId),
        eq(runs.templateId, templateId),
        eq(runs.status, 'due'),
      ),
    )
    .orderBy(asc(runs.periodStart))
    .limit(1)
    .for('update');
  return row ?? null;
}

/** The history of a template, newest date first. */
export async function listRuns(ctx: Ctx, templateId: string, limit: number): Promise<RunRow[]> {
  return ctx.db
    .select()
    .from(runs)
    .where(and(eq(runs.workspaceId, ctx.workspaceId), eq(runs.templateId, templateId)))
    .orderBy(desc(runs.periodStart))
    .limit(limit);
}

/**
 * R-ABO-05: the last day a template has billed – the latest end of a service period (without a
 * period: the date) of its runs that are not skipped. Waiting and failed runs count: their date
 * is reserved and will still be billed. `null`: nothing yet.
 */
export async function billedUntil(ctx: Ctx, templateId: string): Promise<string | null> {
  const [row] = await ctx.db
    .select({
      until: sql<string | null>`max(coalesce(${runs.servicePeriodEnd}, ${runs.periodStart}))::text`,
    })
    .from(runs)
    .where(
      and(
        eq(runs.workspaceId, ctx.workspaceId),
        eq(runs.templateId, templateId),
        sql`${runs.status} <> 'skipped'`,
      ),
    );
  return row?.until ?? null;
}

/** A run skipped because its period was billed already, still to be seen (R-ABO-05). */
const SKIPPED_UNSEEN = sql`(${runs.status} = 'skipped' and ${runs.errorCode} is not null
  and ${runs.acknowledgedAt} is null)`;

/** Runs that need a person (worklist), oldest date first. */
export async function attentionRuns(ctx: Ctx): Promise<RunRow[]> {
  return ctx.db
    .select()
    .from(runs)
    .where(
      and(
        eq(runs.workspaceId, ctx.workspaceId),
        or(
          inArray(runs.status, ['due', 'failed']),
          and(
            eq(runs.status, 'created'),
            isNull(runs.acknowledgedAt),
            or(sql`${runs.issue} is not null`, eq(runs.caughtUp, true)),
          ),
          SKIPPED_UNSEEN,
        ),
      ),
    )
    .orderBy(asc(runs.periodStart), asc(runs.id));
}
