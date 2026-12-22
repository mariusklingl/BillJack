// The only place with database access of the receipts module. Every query filters by the
// workspace of the context; row-level security is the second line. A finalized receipt only ever
// changes `status`, `open_cents`, `cancelled_at` and `cancel_reason` here – the trigger of
// migration 0013 refuses anything else (R-BEL-03).
import type {
  FileRef,
  ReceiptDirection,
  ReceiptListQuery,
  ReceiptListTab,
  ReceiptStatus,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  lte,
  ne,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';

const { receipts, receiptItems, files } = schema;

export type ReceiptRow = typeof receipts.$inferSelect;
export type ItemRow = typeof receiptItems.$inferSelect;
export type ReceiptValues = Omit<
  typeof receipts.$inferInsert,
  'id' | 'workspaceId' | 'createdAt' | 'updatedAt' | 'createdBy'
>;
export type ItemValues = Omit<
  typeof receiptItems.$inferInsert,
  'id' | 'workspaceId' | 'receiptId' | 'createdAt' | 'updatedAt'
>;

/**
 * The ID of the receipt of the outer query, for the subqueries below. Written out: inside a
 * single-table select the query builder leaves the table name off a column, and an unqualified
 * `id` would bind to the table of the subquery.
 */
const outerId = sql`"receipts"."id"`;

const inWorkspace = (ctx: Ctx, id: string) =>
  and(eq(receipts.workspaceId, ctx.workspaceId), eq(receipts.id, id));

// ── single receipt ──────────────────────────────────────────────────────────────────────────

/** The row; with `lock`, held `FOR UPDATE` until the transaction ends. */
export async function findRow(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<ReceiptRow | null> {
  const query = ctx.db.select().from(receipts).where(inWorkspace(ctx, id)).limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

export async function loadItems(ctx: Ctx, receiptId: string): Promise<ItemRow[]> {
  return ctx.db
    .select()
    .from(receiptItems)
    .where(
      and(eq(receiptItems.workspaceId, ctx.workspaceId), eq(receiptItems.receiptId, receiptId)),
    )
    .orderBy(asc(receiptItems.position));
}

// CONTRACT-GAP: `FilesService` has no metadata lookup; reading the file only to describe it would
// load and hash all of it on every `GET`. The `FileRef` is read from `files` (metadata only,
// never the storage key) – as the invoices and settings modules do.
export async function fileRefOf(ctx: Ctx, fileId: string): Promise<FileRef | null> {
  const [row] = await ctx.db
    .select({
      id: files.id,
      name: files.originalName,
      mime: files.mime,
      sizeBytes: files.sizeBytes,
      sha256: files.sha256,
      createdAt: files.createdAt,
    })
    .from(files)
    .where(and(eq(files.workspaceId, ctx.workspaceId), eq(files.id, fileId)))
    .limit(1);
  return row ? { ...row, createdAt: row.createdAt.toISOString() } : null;
}

export async function insertReceipt(ctx: Ctx, values: ReceiptValues): Promise<string> {
  const actor = ctx.actor;
  const [row] = await ctx.db
    .insert(receipts)
    .values({
      ...values,
      workspaceId: ctx.workspaceId,
      createdBy: actor.kind === 'job' ? null : actor.userId,
    })
    .returning({ id: receipts.id });
  if (!row) throw new Error('Receipt was not inserted');
  return row.id;
}

/** Changes a draft; the trigger refuses it once the receipt is finalized. */
export async function updateReceipt(
  ctx: Ctx,
  id: string,
  values: Partial<ReceiptValues>,
): Promise<void> {
  await ctx.db
    .update(receipts)
    .set({ ...values, updatedAt: ctx.clock.now() })
    .where(inWorkspace(ctx, id));
}

/** Replaces the items of a draft as a whole, in the given order. */
export async function replaceItems(
  ctx: Ctx,
  receiptId: string,
  items: readonly ItemValues[],
): Promise<void> {
  await ctx.db
    .delete(receiptItems)
    .where(
      and(eq(receiptItems.workspaceId, ctx.workspaceId), eq(receiptItems.receiptId, receiptId)),
    );
  if (items.length === 0) return;
  await ctx.db
    .insert(receiptItems)
    .values(items.map((item) => ({ ...item, workspaceId: ctx.workspaceId, receiptId })));
}

/** Deletes a draft with its items; the trigger refuses a finalized receipt. */
export async function deleteDraft(ctx: Ctx, id: string): Promise<void> {
  await replaceItems(ctx, id, []);
  await ctx.db.delete(receipts).where(inWorkspace(ctx, id));
}

/** Only what may change after finalizing: open amount and status (R-BEL-03). */
export async function setOpenAmount(
  ctx: Ctx,
  id: string,
  openCents: number,
  status: ReceiptStatus,
): Promise<void> {
  await ctx.db
    .update(receipts)
    .set({ openCents, status, updatedAt: ctx.clock.now() })
    .where(inWorkspace(ctx, id));
}

/**
 * R-BEL-05: the open amount of a receipt in foreign currency together with the rate the payments
 * give – both are derived from the payments, nothing the receipt itself says changes.
 */
export async function setForeignSettlement(
  ctx: Ctx,
  id: string,
  values: {
    openCents: number;
    status: ReceiptStatus;
    exchangeRate: string;
    exchangeRateSource: 'estimated' | 'payment';
  },
): Promise<void> {
  await ctx.db
    .update(receipts)
    .set({ ...values, updatedAt: ctx.clock.now() })
    .where(inWorkspace(ctx, id));
}

/** Cancelling: status, instant and reason – the open amount stays the total (nothing was paid). */
export async function markCancelled(ctx: Ctx, id: string, reason: string, at: Date): Promise<void> {
  await ctx.db
    .update(receipts)
    .set({ status: 'cancelled', cancelledAt: at, cancelReason: reason, updatedAt: at })
    .where(inWorkspace(ctx, id));
}

// ── duplicates (RCP-11, R-BEL-02) ───────────────────────────────────────────────────────────

export interface DuplicateRow {
  readonly id: string;
  readonly status: ReceiptStatus;
  readonly number: string | null;
  readonly counterpartyName: string | null;
  readonly receiptDate: string | null;
  readonly grossCents: number;
}

const duplicateColumns = {
  id: receipts.id,
  status: receipts.status,
  number: receipts.number,
  counterpartyName: receipts.counterpartyName,
  receiptDate: receipts.receiptDate,
  grossCents: receipts.grossCents,
};

/** Other receipts of the workspace that carry the same file, whatever their status. */
export async function sameFile(
  ctx: Ctx,
  exceptId: string,
  sha256: string,
): Promise<DuplicateRow[]> {
  return ctx.db
    .select(duplicateColumns)
    .from(receipts)
    .where(
      and(
        eq(receipts.workspaceId, ctx.workspaceId),
        eq(receipts.fileSha256, sha256),
        ne(receipts.id, exceptId),
      ),
    )
    .orderBy(desc(receipts.createdAt), desc(receipts.id))
    .limit(20);
}

/** The number without blanks and in lower case – what "the same number" means. */
export const normalizedNumber = (column: SQL | typeof receipts.number): SQL =>
  sql`lower(regexp_replace(${column}, '\\s', '', 'g'))`;

/**
 * Other receipts, not cancelled, with the same number (blanks and case do not matter) and the
 * same contact or the same name of the other side.
 */
export async function sameNumber(
  ctx: Ctx,
  exceptId: string,
  input: { number: string; contactId: string | null; counterpartyName: string | null },
): Promise<DuplicateRow[]> {
  const sameSide = [
    input.contactId === null ? undefined : eq(receipts.contactId, input.contactId),
    input.counterpartyName === null
      ? undefined
      : sql`lower(btrim(${receipts.counterpartyName})) = lower(btrim(${input.counterpartyName}))`,
  ].filter((condition): condition is SQL => condition !== undefined);
  if (sameSide.length === 0) return [];
  return ctx.db
    .select(duplicateColumns)
    .from(receipts)
    .where(
      and(
        eq(receipts.workspaceId, ctx.workspaceId),
        ne(receipts.id, exceptId),
        ne(receipts.status, 'cancelled'),
        isNotNull(receipts.number),
        sql`${normalizedNumber(receipts.number)} = ${normalizedNumber(sql`${input.number}`)}`,
        sql`(${sql.join(sameSide, sql` or `)})`,
      ),
    )
    .orderBy(desc(receipts.createdAt), desc(receipts.id))
    .limit(20);
}

// ── lists ───────────────────────────────────────────────────────────────────────────────────

/** `like` patterns: the user's words are searched for literally. */
const escapeLike = (word: string): string => word.replace(/[\\%_]/g, (char) => `\\${char}`);

export interface ListFilter {
  readonly direction?: ReceiptDirection | undefined;
  readonly words: readonly string[];
  readonly contactId?: string | undefined;
  readonly categoryId?: string | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}

const overdue = (today: string): SQL =>
  sql`(${receipts.status} in ('open', 'partially_paid') and ${receipts.dueDate} < ${today}::date)`;

function tabCondition(tab: ReceiptListTab, today: string): SQL | undefined {
  if (tab === 'all') return undefined;
  if (tab === 'overdue') return overdue(today);
  return eq(receipts.status, tab);
}

function filterCondition(ctx: Ctx, filter: ListFilter): SQL | undefined {
  return and(
    eq(receipts.workspaceId, ctx.workspaceId),
    filter.direction ? eq(receipts.direction, filter.direction) : undefined,
    ...filter.words.map(
      (word) => sql`${receipts.searchText} like ${`%${escapeLike(word)}%`} escape '\\'`,
    ),
    filter.contactId ? eq(receipts.contactId, filter.contactId) : undefined,
    filter.categoryId
      ? sql`exists (select 1 from ${receiptItems} where ${receiptItems.receiptId} = ${outerId}
          and ${receiptItems.categoryId} = ${filter.categoryId}::uuid)`
      : undefined,
    filter.from ? gte(receipts.receiptDate, filter.from) : undefined,
    filter.to ? lte(receipts.receiptDate, filter.to) : undefined,
  );
}

export interface PageCursor {
  readonly value: string;
  readonly id: string;
}

type Sort = ReceiptListQuery['sort'];
type SortKey = 'date' | 'added' | 'due' | 'gross';

const SORTS: Record<Sort, { key: SortKey; descending: boolean }> = {
  date: { key: 'date', descending: false },
  '-date': { key: 'date', descending: true },
  added: { key: 'added', descending: false },
  '-added': { key: 'added', descending: true },
  due: { key: 'due', descending: false },
  '-due': { key: 'due', descending: true },
  gross: { key: 'gross', descending: false },
  '-gross': { key: 'gross', descending: true },
};

const INSTANT_TEXT = sql`'YYYY-MM-DD"T"HH24:MI:SS.US'`;

/**
 * The sort value of a row as text. A draft without a receipt date sorts by its last change after
 * every date (`z…`), so the newest-first list starts with it.
 */
function sortValue(key: Exclude<SortKey, 'gross'>): SQL<string> {
  switch (key) {
    case 'date':
      return sql<string>`(case when ${receipts.receiptDate} is null
        then 'z' || to_char(${receipts.updatedAt} at time zone 'UTC', ${INSTANT_TEXT})
        else ${receipts.receiptDate}::text end)`;
    case 'added':
      return sql<string>`to_char(${receipts.createdAt} at time zone 'UTC', ${INSTANT_TEXT})`;
    case 'due':
      return sql<string>`coalesce(${receipts.dueDate}::text, '')`;
  }
}

export interface ListRow {
  readonly id: string;
  readonly status: ReceiptStatus;
  readonly direction: ReceiptDirection;
  readonly number: string | null;
  readonly contactId: string | null;
  readonly counterpartyName: string | null;
  readonly receiptDate: string | null;
  readonly dueDate: string | null;
  readonly grossCents: number;
  readonly openCents: number;
  readonly itemCount: number;
  /** The category of the first item; read it only when `itemCount` is 1. */
  readonly firstCategoryId: string | null;
  readonly fileId: string | null;
  readonly finalizedAt: Date | null;
  readonly createdAt: Date;
  readonly sortValue: string;
}

const listColumns = {
  id: receipts.id,
  status: receipts.status,
  direction: receipts.direction,
  number: receipts.number,
  contactId: receipts.contactId,
  counterpartyName: receipts.counterpartyName,
  receiptDate: receipts.receiptDate,
  dueDate: receipts.dueDate,
  grossCents: receipts.grossCents,
  openCents: receipts.openCents,
  itemCount: sql<number>`(select count(*)::int from ${receiptItems}
    where ${receiptItems.receiptId} = ${outerId})`,
  firstCategoryId: sql<string | null>`(select ${receiptItems.categoryId} from ${receiptItems}
    where ${receiptItems.receiptId} = ${outerId} order by ${receiptItems.position} limit 1)`,
  fileId: receipts.fileId,
  finalizedAt: receipts.finalizedAt,
  createdAt: receipts.createdAt,
};

/** One page in the order of `sort`, with `id` as the second key; `limit + 1` tells "more". */
export async function listRows(
  ctx: Ctx,
  filter: ListFilter,
  tab: ReceiptListTab,
  today: string,
  sort: Sort,
  cursor: PageCursor | null,
  limit: number,
): Promise<ListRow[]> {
  const { key, descending } = SORTS[sort];
  const value: SQL = key === 'gross' ? sql`${receipts.grossCents}` : sortValue(key);
  const cursorValue =
    key === 'gross' ? sql`${cursor?.value ?? '0'}::bigint` : sql`${cursor?.value ?? ''}`;
  const after = cursor
    ? descending
      ? sql`(${value}, ${receipts.id}) < (${cursorValue}, ${cursor.id}::uuid)`
      : sql`(${value}, ${receipts.id}) > (${cursorValue}, ${cursor.id}::uuid)`
    : undefined;
  const order = descending ? desc : asc;
  return ctx.db
    .select({ ...listColumns, sortValue: sql<string>`(${value})::text` })
    .from(receipts)
    .where(and(filterCondition(ctx, filter), tabCondition(tab, today), after))
    .orderBy(order(value), order(receipts.id))
    .limit(limit);
}

/** Counts per tab and the open sums of finalized, not cancelled receipts. */
export async function summary(ctx: Ctx, filter: ListFilter, today: string) {
  const count = (condition: SQL | undefined) =>
    condition === undefined
      ? sql<number>`count(*)::int`
      : sql<number>`(count(*) filter (where ${condition}))::int`;
  const openSum = (direction: ReceiptDirection) =>
    sql<string>`(coalesce(sum(${receipts.openCents}) filter (where ${receipts.finalizedAt} is not null
      and ${receipts.status} <> 'cancelled' and ${receipts.direction} = ${direction}), 0))::text`;
  const [row] = await ctx.db
    .select({
      all: count(undefined),
      draft: count(tabCondition('draft', today)),
      open: count(tabCondition('open', today)),
      overdue: count(tabCondition('overdue', today)),
      partially_paid: count(tabCondition('partially_paid', today)),
      paid: count(tabCondition('paid', today)),
      cancelled: count(tabCondition('cancelled', today)),
      openExpense: openSum('expense'),
      openIncome: openSum('income'),
    })
    .from(receipts)
    .where(filterCondition(ctx, filter));
  return {
    counts: {
      all: row?.all ?? 0,
      draft: row?.draft ?? 0,
      open: row?.open ?? 0,
      overdue: row?.overdue ?? 0,
      partially_paid: row?.partially_paid ?? 0,
      paid: row?.paid ?? 0,
      cancelled: row?.cancelled ?? 0,
    },
    openExpenseCents: Number(row?.openExpense ?? 0),
    openIncomeCents: Number(row?.openIncome ?? 0),
  };
}

export interface ExportRow extends Omit<ListRow, 'sortValue' | 'firstCategoryId'> {
  readonly notes: string | null;
  readonly paymentMethod: ReceiptRow['paymentMethod'];
  readonly rcTaxCents: number | null;
  readonly privateTotalCents: number;
  readonly categoryIds: string[];
}

/** Finalized receipts of the filter for the CSV export, oldest first. */
export async function exportRows(
  ctx: Ctx,
  filter: ListFilter,
  tab: ReceiptListTab,
  today: string,
): Promise<ExportRow[]> {
  const { firstCategoryId: _first, ...columns } = listColumns;
  const rows = await ctx.db
    .select({
      ...columns,
      notes: receipts.notes,
      paymentMethod: receipts.paymentMethod,
      rcTaxCents: receipts.rcTaxCents,
      privateTotal: sql<string>`(select coalesce(sum(${receiptItems.privateCents}), 0)::text
        from ${receiptItems} where ${receiptItems.receiptId} = ${outerId})`,
      categoryIds: sql<
        string[]
      >`(select coalesce(array_agg(distinct ${receiptItems.categoryId}::text), '{}')
        from ${receiptItems} where ${receiptItems.receiptId} = ${outerId})`,
    })
    .from(receipts)
    .where(
      and(filterCondition(ctx, filter), tabCondition(tab, today), isNotNull(receipts.finalizedAt)),
    )
    .orderBy(asc(receipts.receiptDate), asc(receipts.createdAt), asc(receipts.id))
    .limit(50_000);
  return rows.map(({ privateTotal, ...row }) => ({
    ...row,
    privateTotalCents: Number(privateTotal),
  }));
}

/** Finalized receipts with an open amount (for the allocation module). */
export async function openRows(
  ctx: Ctx,
  filter: { direction?: ReceiptDirection | undefined; contactId?: string | undefined },
): Promise<ListRow[]> {
  return ctx.db
    .select({ ...listColumns, sortValue: sql<string>`''` })
    .from(receipts)
    .where(
      and(
        eq(receipts.workspaceId, ctx.workspaceId),
        inArray(receipts.status, ['open', 'partially_paid']),
        filter.direction ? eq(receipts.direction, filter.direction) : undefined,
        filter.contactId ? eq(receipts.contactId, filter.contactId) : undefined,
      ),
    )
    .orderBy(sql`${receipts.dueDate} asc nulls last`, asc(receipts.id))
    .limit(1000);
}

// ── reports ──────────────────────────────────────────────────────────────

/** Drafts with a receipt date between `from` and `to`. */
export async function countDraftsDated(ctx: Ctx, from: string, to: string): Promise<number> {
  const [row] = await ctx.db
    .select({ count: sql<number>`count(*)::int` })
    .from(receipts)
    .where(
      and(
        eq(receipts.workspaceId, ctx.workspaceId),
        eq(receipts.status, 'draft'),
        gte(receipts.receiptDate, from),
        lte(receipts.receiptDate, to),
      ),
    );
  return row?.count ?? 0;
}

export interface ReverseChargeRow {
  readonly id: string;
  readonly period: string;
  readonly baseCents: number;
  readonly taxCents: number;
  /**
   * R-BEL-05/R-KU-09: the base of a receipt in foreign currency was not converted with the BMF
   * monthly rate – the amount is provisional (estimated rate).
   */
  readonly provisional: boolean;
}

/** Finalized, not cancelled receipts with § 13b tax declared in a quarter of `year` (R-KU-09). */
export async function reverseChargeOfYear(ctx: Ctx, year: number): Promise<ReverseChargeRow[]> {
  const rows = await ctx.db
    .select({
      id: receipts.id,
      period: receipts.rcPeriod,
      baseCents: receipts.rcBaseCents,
      taxCents: receipts.rcTaxCents,
      assumptions: receipts.rcAssumptions,
    })
    .from(receipts)
    .where(
      and(
        eq(receipts.workspaceId, ctx.workspaceId),
        isNotNull(receipts.finalizedAt),
        ne(receipts.status, 'cancelled'),
        ne(receipts.reverseCharge, 'none'),
        sql`${receipts.rcPeriod} like ${`${String(year)}-Q%`}`,
      ),
    )
    .orderBy(asc(receipts.rcPeriod), asc(receipts.id));
  return rows.flatMap((row) =>
    row.period === null
      ? []
      : [
          {
            id: row.id,
            period: row.period,
            baseCents: row.baseCents ?? 0,
            taxCents: row.taxCents ?? 0,
            provisional: row.assumptions.includes('exchange_rate_estimated'),
          },
        ],
  );
}

/** Ids of finalized receipts in id order, after `after` (the index rebuild of the search). */
export async function finalizedIdPage(
  ctx: Ctx,
  after: string | null,
  limit: number,
): Promise<string[]> {
  const rows = await ctx.db
    .select({ id: receipts.id })
    .from(receipts)
    .where(
      and(
        eq(receipts.workspaceId, ctx.workspaceId),
        isNotNull(receipts.finalizedAt),
        after === null ? undefined : gt(receipts.id, after),
      ),
    )
    .orderBy(asc(receipts.id))
    .limit(limit);
  return rows.map((row) => row.id);
}
