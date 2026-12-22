// The only place with database access of the banking module. Every query filters by the
// workspace of the context; row-level security is the second line. Amounts are summed in the
// database and read back as text, so no sum ever passes through a float.
import { dateSchema, type FileRef, type TransactionListQuery } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, asc, desc, eq, gt, gte, inArray, lt, lte, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Ctx } from '../../kernel/index.ts';

const {
  paymentAccounts,
  bankImports,
  bankImportMappings,
  bankCoverageConfirmations,
  transactions,
  files,
  users,
} = schema;

export type AccountRow = typeof paymentAccounts.$inferSelect;
export type TransactionRow = typeof transactions.$inferSelect;
export type BankImportRow = typeof bankImports.$inferSelect;
export type TransactionInsert = Omit<
  typeof transactions.$inferInsert,
  'id' | 'workspaceId' | 'createdBy' | 'createdAt' | 'updatedAt'
>;

const accountIs = (ctx: Ctx, id: string): SQL | undefined =>
  and(eq(paymentAccounts.workspaceId, ctx.workspaceId), eq(paymentAccounts.id, id));
const transactionIs = (ctx: Ctx, id: string): SQL | undefined =>
  and(eq(transactions.workspaceId, ctx.workspaceId), eq(transactions.id, id));
const importIs = (ctx: Ctx, id: string): SQL | undefined =>
  and(eq(bankImports.workspaceId, ctx.workspaceId), eq(bankImports.id, id));

const actorId = (ctx: Ctx): string | null => (ctx.actor.kind === 'job' ? null : ctx.actor.userId);

// ── payment accounts ────────────────────────────────────────────────────────────────────────

/** The row; with `lock`, held `FOR UPDATE` until the transaction ends. */
export async function findAccount(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<AccountRow | null> {
  const query = ctx.db.select().from(paymentAccounts).where(accountIs(ctx, id)).limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

/** Banks first, then the cash box, then „Privat bezahlt“; each in the order of creation. */
export async function listAccountRows(ctx: Ctx, includeArchived: boolean): Promise<AccountRow[]> {
  const rank = sql`case ${paymentAccounts.kind} when 'bank' then 0 when 'cash' then 1 else 2 end`;
  return ctx.db
    .select()
    .from(paymentAccounts)
    .where(
      and(
        eq(paymentAccounts.workspaceId, ctx.workspaceId),
        includeArchived ? undefined : sql`${paymentAccounts.archivedAt} is null`,
      ),
    )
    .orderBy(asc(rank), asc(paymentAccounts.createdAt), asc(paymentAccounts.id));
}

/**
 * Creates „Barkasse“ and „Privat bezahlt“ if they are missing. Safe to call at the same time from
 * several requests: the unique index decides and the loser inserts nothing. Returns the accounts
 * this call created.
 */
export async function insertMissingSystemAccounts(ctx: Ctx): Promise<AccountRow[]> {
  return ctx.db
    .insert(paymentAccounts)
    .values([
      { workspaceId: ctx.workspaceId, name: 'Barkasse', kind: 'cash', systemKey: 'cash' },
      {
        workspaceId: ctx.workspaceId,
        name: 'Privat bezahlt',
        kind: 'private',
        systemKey: 'private',
      },
    ])
    .onConflictDoNothing()
    .returning();
}

export type AccountValues = Omit<
  typeof paymentAccounts.$inferInsert,
  'id' | 'workspaceId' | 'createdAt' | 'updatedAt'
>;

export async function insertAccount(ctx: Ctx, values: AccountValues): Promise<string> {
  const [row] = await ctx.db
    .insert(paymentAccounts)
    .values({ ...values, workspaceId: ctx.workspaceId })
    .returning({ id: paymentAccounts.id });
  if (!row) throw new Error('Account was not inserted');
  return row.id;
}

export async function updateAccount(
  ctx: Ctx,
  id: string,
  values: Partial<AccountValues>,
): Promise<void> {
  await ctx.db
    .update(paymentAccounts)
    .set({ ...values, updatedAt: ctx.clock.now() })
    .where(accountIs(ctx, id));
}

export async function accountNameTaken(
  ctx: Ctx,
  name: string,
  exceptId: string | null,
): Promise<boolean> {
  const [row] = await ctx.db
    .select({ id: paymentAccounts.id })
    .from(paymentAccounts)
    .where(
      and(
        eq(paymentAccounts.workspaceId, ctx.workspaceId),
        sql`lower(${paymentAccounts.name}) = lower(${name})`,
        exceptId ? sql`${paymentAccounts.id} <> ${exceptId}` : undefined,
      ),
    )
    .limit(1);
  return row !== undefined;
}

export interface AccountStats {
  readonly count: number;
  /** Sum of all amounts. */
  readonly sumCents: number;
  readonly openCount: number;
  /** Sum of the amounts booked up to and including the account's "Saldo laut Bank" date. */
  readonly sumUntilBankDateCents: number;
}

/** Counts and sums per account in one pass; accounts without transactions are not in the map. */
export async function accountStats(
  ctx: Ctx,
  accountIds: readonly string[],
): Promise<Map<string, AccountStats>> {
  if (accountIds.length === 0) return new Map();
  const rows = await ctx.db
    .select({
      accountId: transactions.accountId,
      count: sql<number>`count(*)::int`,
      sum: sql<string>`coalesce(sum(${transactions.amountCents}), 0)::text`,
      open: sql<number>`(count(*) filter (where ${transactions.state} in ('open', 'partial')))::int`,
      untilBank: sql<string>`coalesce(sum(${transactions.amountCents}) filter (where ${transactions.bookingDate} <= ${paymentAccounts.bankBalanceDate}), 0)::text`,
    })
    .from(transactions)
    .innerJoin(paymentAccounts, eq(paymentAccounts.id, transactions.accountId))
    .where(
      and(
        eq(transactions.workspaceId, ctx.workspaceId),
        inArray(transactions.accountId, [...accountIds]),
      ),
    )
    .groupBy(transactions.accountId, paymentAccounts.bankBalanceDate);
  return new Map(
    rows.map((row) => [
      row.accountId,
      {
        count: row.count,
        sumCents: Number(row.sum),
        openCount: row.open,
        sumUntilBankDateCents: Number(row.untilBank),
      },
    ]),
  );
}

export async function lastImportDates(ctx: Ctx): Promise<Map<string, Date>> {
  const rows = await ctx.db
    .select({
      accountId: bankImports.accountId,
      at: sql<Date>`max(${bankImports.importedAt})`.mapWith(bankImports.importedAt),
    })
    .from(bankImports)
    .where(eq(bankImports.workspaceId, ctx.workspaceId))
    .groupBy(bankImports.accountId);
  return new Map(rows.map((row) => [row.accountId, row.at]));
}

export async function hasTransactions(ctx: Ctx, accountId: string): Promise<boolean> {
  const [row] = await ctx.db
    .select({ id: transactions.id })
    .from(transactions)
    .where(
      and(eq(transactions.workspaceId, ctx.workspaceId), eq(transactions.accountId, accountId)),
    )
    .limit(1);
  return row !== undefined;
}

// ── import ──────────────────────────────────────────────────────────────────────────────────

/** How many stored lines of the account have each of the fingerprints (R-BANK-03). */
export async function storedCounts(
  ctx: Ctx,
  accountId: string,
  fingerprints: readonly string[],
): Promise<Map<string, number>> {
  if (fingerprints.length === 0) return new Map();
  // One JSON parameter instead of tens of thousands of placeholders.
  const wanted = JSON.stringify([...new Set(fingerprints)]);
  const rows = await ctx.db
    .select({
      fingerprint: transactions.fingerprint,
      count: sql<number>`count(*)::int`,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.workspaceId, ctx.workspaceId),
        eq(transactions.accountId, accountId),
        sql`${transactions.fingerprint} in (select jsonb_array_elements_text(${wanted}::jsonb))`,
      ),
    )
    .groupBy(transactions.fingerprint);
  const counts = new Map<string, number>();
  for (const row of rows) if (row.fingerprint !== null) counts.set(row.fingerprint, row.count);
  return counts;
}

/** Newest booking date of the account, `null` while it has no transactions. */
export async function newestBookingDate(ctx: Ctx, accountId: string): Promise<string | null> {
  const [row] = await ctx.db
    .select({ date: sql<string | null>`max(${transactions.bookingDate})` })
    .from(transactions)
    .where(
      and(eq(transactions.workspaceId, ctx.workspaceId), eq(transactions.accountId, accountId)),
    );
  return row?.date ?? null;
}

/**
 * The last booking day of lines that came into the account through an import of another profile
 * than `profile`; `null` when there are none. After a change of format, new lines up to this day
 * may already be there under a fingerprint of the other format.
 */
export async function lastBookingDateOfOtherProfiles(
  ctx: Ctx,
  accountId: string,
  profile: BankImportRow['profile'],
  /**
   * `custom_csv`: the mapping the file is read with. Lines read with another mapping count as
   * another format too – a changed mapping may give the same line another fingerprint.
   */
  mappingId: string | null = null,
): Promise<string | null> {
  const other =
    profile === 'custom_csv'
      ? sql`(${bankImports.profile} <> ${profile} or ${bankImports.mappingId} is distinct from ${mappingId})`
      : sql`${bankImports.profile} <> ${profile}`;
  const [row] = await ctx.db
    .select({ date: sql<string | null>`max(${transactions.bookingDate})` })
    .from(transactions)
    .innerJoin(bankImports, eq(bankImports.id, transactions.importId))
    .where(
      and(
        eq(transactions.workspaceId, ctx.workspaceId),
        eq(transactions.accountId, accountId),
        other,
      ),
    );
  return row?.date ?? null;
}

/** The latest import of a file with this hash into the account. */
export async function findImportByHash(
  ctx: Ctx,
  accountId: string,
  sha256: string,
): Promise<{ id: string; importedAt: Date } | null> {
  const [row] = await ctx.db
    .select({ id: bankImports.id, importedAt: bankImports.importedAt })
    .from(bankImports)
    .innerJoin(files, eq(files.id, bankImports.fileId))
    .where(
      and(
        eq(bankImports.workspaceId, ctx.workspaceId),
        eq(bankImports.accountId, accountId),
        eq(files.sha256, sha256),
      ),
    )
    .orderBy(desc(bankImports.importedAt), desc(bankImports.id))
    .limit(1);
  return row ?? null;
}

export type ImportValues = Omit<
  typeof bankImports.$inferInsert,
  'id' | 'workspaceId' | 'createdBy' | 'retentionClass'
>;

export async function insertImport(ctx: Ctx, values: ImportValues): Promise<string> {
  const [row] = await ctx.db
    .insert(bankImports)
    .values({ ...values, workspaceId: ctx.workspaceId, createdBy: actorId(ctx) })
    .returning({ id: bankImports.id });
  if (!row) throw new Error('Import was not inserted');
  return row.id;
}

/** Inserts lines in batches, so a file of 20,000 lines stays below the driver's parameter limit. */
export async function insertTransactions(
  ctx: Ctx,
  rows: readonly TransactionInsert[],
): Promise<void> {
  const BATCH = 500;
  for (let offset = 0; offset < rows.length; offset += BATCH) {
    await ctx.db.insert(transactions).values(
      rows.slice(offset, offset + BATCH).map((row) => ({
        ...row,
        workspaceId: ctx.workspaceId,
        createdBy: actorId(ctx),
      })),
    );
  }
}

export interface ImportDetailRow {
  readonly row: BankImportRow;
  readonly file: FileRef;
  readonly importedByName: string | null;
}

const importColumns = () => ({
  row: bankImports,
  file: {
    id: files.id,
    name: files.originalName,
    mime: files.mime,
    sizeBytes: files.sizeBytes,
    sha256: files.sha256,
    createdAt: files.createdAt,
  },
  importedByName: users.name,
});

type ImportJoined = {
  row: BankImportRow;
  file: {
    id: string;
    name: string;
    mime: string;
    sizeBytes: number;
    sha256: string;
    createdAt: Date;
  };
  importedByName: string | null;
};

const toImportDetail = (joined: ImportJoined): ImportDetailRow => ({
  row: joined.row,
  file: { ...joined.file, createdAt: joined.file.createdAt.toISOString() },
  importedByName: joined.importedByName,
});

export async function findImport(ctx: Ctx, id: string): Promise<ImportDetailRow | null> {
  const [joined] = await ctx.db
    .select(importColumns())
    .from(bankImports)
    .innerJoin(files, eq(files.id, bankImports.fileId))
    .leftJoin(users, eq(users.id, bankImports.createdBy))
    .where(importIs(ctx, id))
    .limit(1);
  return joined ? toImportDetail(joined) : null;
}

export interface ImportCursor {
  readonly at: string;
  readonly id: string;
}

/** Newest first; the cursor is the instant and ID of the last row of the previous page. */
export async function listImports(
  ctx: Ctx,
  filter: { accountId?: string | undefined },
  cursor: ImportCursor | null,
  limit: number,
): Promise<ImportDetailRow[]> {
  const joined = await ctx.db
    .select(importColumns())
    .from(bankImports)
    .innerJoin(files, eq(files.id, bankImports.fileId))
    .leftJoin(users, eq(users.id, bankImports.createdBy))
    .where(
      and(
        eq(bankImports.workspaceId, ctx.workspaceId),
        filter.accountId ? eq(bankImports.accountId, filter.accountId) : undefined,
        cursor
          ? sql`(${bankImports.importedAt}, ${bankImports.id}) < (${cursor.at}::timestamptz, ${cursor.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(bankImports.importedAt), desc(bankImports.id))
    .limit(limit);
  return joined.map(toImportDetail);
}

// ── transactions ────────────────────────────────────────────────────────────────────────────

export async function findTransaction(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<TransactionRow | null> {
  const query = ctx.db.select().from(transactions).where(transactionIs(ctx, id)).limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

/** The transaction with the name and time of its import, if it has one. */
export async function findTransactionImport(
  ctx: Ctx,
  importId: string,
): Promise<{ id: string; fileName: string; importedAt: Date } | null> {
  const [row] = await ctx.db
    .select({
      id: bankImports.id,
      fileName: files.originalName,
      importedAt: bankImports.importedAt,
    })
    .from(bankImports)
    .innerJoin(files, eq(files.id, bankImports.fileId))
    .where(importIs(ctx, importId))
    .limit(1);
  return row ?? null;
}

export async function insertTransaction(ctx: Ctx, values: TransactionInsert): Promise<string> {
  const [row] = await ctx.db
    .insert(transactions)
    .values({ ...values, workspaceId: ctx.workspaceId, createdBy: actorId(ctx) })
    .returning({ id: transactions.id });
  if (!row) throw new Error('Transaction was not inserted');
  return row.id;
}

/** The three columns that may change after a line is stored (R-BANK-05). */
export async function updateTransaction(
  ctx: Ctx,
  id: string,
  values: Partial<
    Pick<TransactionRow, 'openCents' | 'state' | 'note' | 'ignoreReason' | 'ignoreNote'>
  >,
): Promise<void> {
  await ctx.db
    .update(transactions)
    .set({ ...values, updatedAt: ctx.clock.now() })
    .where(transactionIs(ctx, id));
}

/** Sum of all amounts of an account (the balance without its opening part). */
export async function accountSum(ctx: Ctx, accountId: string): Promise<number> {
  const [row] = await ctx.db
    .select({ sum: sql<string>`coalesce(sum(${transactions.amountCents}), 0)::text` })
    .from(transactions)
    .where(
      and(eq(transactions.workspaceId, ctx.workspaceId), eq(transactions.accountId, accountId)),
    );
  return Number(row?.sum ?? '0');
}

/** The movements of an account added up per booking day, oldest first. */
export async function accountDailySums(
  ctx: Ctx,
  accountId: string,
): Promise<{ date: string; sumCents: number }[]> {
  const rows = await ctx.db
    .select({
      date: transactions.bookingDate,
      sum: sql<string>`sum(${transactions.amountCents})::text`,
    })
    .from(transactions)
    .where(
      and(eq(transactions.workspaceId, ctx.workspaceId), eq(transactions.accountId, accountId)),
    )
    .groupBy(transactions.bookingDate)
    .orderBy(transactions.bookingDate);
  return rows.map((row) => ({ date: row.date, sumCents: Number(row.sum) }));
}

// ── transaction list ────────────────────────────────────────────────────────────────────────

/** `like` patterns: the user's words are searched for literally. */
const escapeLike = (word: string): string => word.replace(/[\\%_]/g, (char) => `\\${char}`);

export interface TransactionFilter {
  readonly accountId?: string | undefined;
  readonly tab: TransactionListQuery['tab'];
  readonly words: readonly string[];
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly direction?: 'in' | 'out' | undefined;
  readonly importId?: string | undefined;
}

function filterCondition(ctx: Ctx, filter: TransactionFilter): SQL | undefined {
  return and(
    eq(transactions.workspaceId, ctx.workspaceId),
    filter.accountId ? eq(transactions.accountId, filter.accountId) : undefined,
    filter.tab === 'open' ? inArray(transactions.state, ['open', 'partial']) : undefined,
    filter.tab === 'allocated' ? eq(transactions.state, 'allocated') : undefined,
    filter.tab === 'ignored' ? eq(transactions.state, 'ignored') : undefined,
    ...filter.words.map(
      (word) => sql`${transactions.searchText} like ${`%${escapeLike(word)}%`} escape '\\'`,
    ),
    filter.from ? gte(transactions.bookingDate, filter.from) : undefined,
    filter.to ? lte(transactions.bookingDate, filter.to) : undefined,
    filter.direction === 'in' ? gt(transactions.amountCents, 0) : undefined,
    filter.direction === 'out' ? lt(transactions.amountCents, 0) : undefined,
    filter.importId ? eq(transactions.importId, filter.importId) : undefined,
  );
}

export interface TransactionCursor {
  readonly value: string;
  readonly id: string;
}

type Sort = TransactionListQuery['sort'];

const SORTS: Record<Sort, { key: 'date' | 'amount'; descending: boolean }> = {
  '-date': { key: 'date', descending: true },
  date: { key: 'date', descending: false },
  '-amount': { key: 'amount', descending: true },
  amount: { key: 'amount', descending: false },
};

export function cursorOf(row: TransactionRow, sort: Sort): TransactionCursor {
  return {
    value: SORTS[sort].key === 'date' ? row.bookingDate : String(row.amountCents),
    id: row.id,
  };
}

export async function listTransactionRows(
  ctx: Ctx,
  filter: TransactionFilter,
  sort: Sort,
  cursor: TransactionCursor | null,
  limit: number,
): Promise<TransactionRow[]> {
  const { key, descending } = SORTS[sort];
  const column = key === 'date' ? transactions.bookingDate : transactions.amountCents;
  const cast = key === 'date' ? sql`date` : sql`bigint`;
  const after = cursor
    ? descending
      ? sql`(${column}, ${transactions.id}) < (${cursor.value}::${cast}, ${cursor.id}::uuid)`
      : sql`(${column}, ${transactions.id}) > (${cursor.value}::${cast}, ${cursor.id}::uuid)`
    : undefined;
  const order = descending ? desc : asc;
  return ctx.db
    .select()
    .from(transactions)
    .where(and(filterCondition(ctx, filter), after))
    .orderBy(order(column), order(transactions.id))
    .limit(limit);
}

export interface SummaryRow {
  readonly count: number;
  readonly openCount: number;
  readonly sumCents: number;
  readonly inCents: number;
  readonly outCents: number;
}

export async function summaryRow(ctx: Ctx, filter: TransactionFilter): Promise<SummaryRow> {
  const [row] = await ctx.db
    .select({
      count: sql<number>`count(*)::int`,
      open: sql<number>`(count(*) filter (where ${transactions.state} in ('open', 'partial')))::int`,
      sum: sql<string>`coalesce(sum(${transactions.amountCents}), 0)::text`,
      in: sql<string>`coalesce(sum(${transactions.amountCents}) filter (where ${transactions.amountCents} > 0), 0)::text`,
      out: sql<string>`coalesce(sum(${transactions.amountCents}) filter (where ${transactions.amountCents} < 0), 0)::text`,
    })
    .from(transactions)
    .where(filterCondition(ctx, filter));
  return {
    count: row?.count ?? 0,
    openCount: row?.open ?? 0,
    sumCents: Number(row?.sum ?? '0'),
    inCents: Number(row?.in ?? '0'),
    outCents: Number(row?.out ?? '0'),
  };
}

/** Transactions that still have something to allocate (open or partial), newest first. */
export async function openTransactionRows(
  ctx: Ctx,
  filter: {
    accountId?: string | undefined;
    direction?: 'in' | 'out' | undefined;
    from?: string | undefined;
    to?: string | undefined;
  },
  limit: number,
): Promise<TransactionRow[]> {
  return ctx.db
    .select()
    .from(transactions)
    .where(
      filterCondition(ctx, {
        accountId: filter.accountId,
        tab: 'open',
        words: [],
        direction: filter.direction,
        from: filter.from,
        to: filter.to,
      }),
    )
    .orderBy(desc(transactions.bookingDate), desc(transactions.id))
    .limit(limit);
}

/** Count and earliest booking day of the open lines, without any limit. */
export async function openTransactionSummary(
  ctx: Ctx,
  filter: {
    accountId?: string | undefined;
    direction?: 'in' | 'out' | undefined;
    from?: string | undefined;
    to?: string | undefined;
  },
): Promise<{ count: number; oldestBookingDate: string | null }> {
  const [row] = await ctx.db
    .select({
      count: sql<number>`count(*)::int`,
      oldest: sql<string | null>`min(${transactions.bookingDate})::text`,
    })
    .from(transactions)
    .where(
      filterCondition(ctx, {
        accountId: filter.accountId,
        tab: 'open',
        words: [],
        direction: filter.direction,
        from: filter.from,
        to: filter.to,
      }),
    );
  return { count: row?.count ?? 0, oldestBookingDate: row?.oldest ?? null };
}

/** Count and sum of the ignored lines of one direction, booking days from … to (R-EUR-05). */
export async function ignoredTransactionSummary(
  ctx: Ctx,
  filter: { direction: 'in' | 'out'; from?: string | undefined; to?: string | undefined },
): Promise<{ count: number; sumCents: number }> {
  const [row] = await ctx.db
    .select({
      count: sql<number>`count(*)::int`,
      sum: sql<string>`coalesce(sum(abs(${transactions.amountCents})), 0)::text`,
    })
    .from(transactions)
    .where(
      filterCondition(ctx, {
        accountId: undefined,
        tab: 'ignored',
        words: [],
        direction: filter.direction,
        from: filter.from,
        to: filter.to,
      }),
    );
  return { count: row?.count ?? 0, sumCents: Number(row?.sum ?? '0') };
}

/** Transactions in id order, after `after`; of one import when `importId` is given (search index). */
export async function transactionPage(
  ctx: Ctx,
  options: { importId?: string; after: string | null; limit: number },
): Promise<TransactionRow[]> {
  return ctx.db
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.workspaceId, ctx.workspaceId),
        options.importId === undefined ? undefined : eq(transactions.importId, options.importId),
        options.after === null ? undefined : gt(transactions.id, options.after),
      ),
    )
    .orderBy(asc(transactions.id))
    .limit(options.limit);
}

// ── column mappings (`custom_csv`) ──────────────────────────────────────

export type MappingRow = typeof bankImportMappings.$inferSelect;

export interface MappingDetailRow {
  readonly row: MappingRow;
  readonly createdByName: string | null;
}

const mappingColumns = () => ({ row: bankImportMappings, createdByName: users.name });

/** The valid mapping of an account: the newest one. */
export async function findCurrentMapping(
  ctx: Ctx,
  accountId: string,
): Promise<MappingDetailRow | null> {
  const [joined] = await ctx.db
    .select(mappingColumns())
    .from(bankImportMappings)
    .leftJoin(users, eq(users.id, bankImportMappings.createdBy))
    .where(
      and(
        eq(bankImportMappings.workspaceId, ctx.workspaceId),
        eq(bankImportMappings.accountId, accountId),
      ),
    )
    .orderBy(desc(bankImportMappings.validFrom), desc(bankImportMappings.id))
    .limit(1);
  return joined ?? null;
}

export async function findMapping(ctx: Ctx, id: string): Promise<MappingDetailRow | null> {
  const [joined] = await ctx.db
    .select(mappingColumns())
    .from(bankImportMappings)
    .leftJoin(users, eq(users.id, bankImportMappings.createdBy))
    .where(and(eq(bankImportMappings.workspaceId, ctx.workspaceId), eq(bankImportMappings.id, id)))
    .limit(1);
  return joined ?? null;
}

export type MappingValues = Pick<
  typeof bankImportMappings.$inferInsert,
  'accountId' | 'mapping' | 'header' | 'headerSignature' | 'validFrom'
>;

/** Appends a mapping; the old ones stay as they are. */
export async function insertMapping(ctx: Ctx, values: MappingValues): Promise<string> {
  const [row] = await ctx.db
    .insert(bankImportMappings)
    .values({ ...values, workspaceId: ctx.workspaceId, createdBy: actorId(ctx) })
    .returning({ id: bankImportMappings.id });
  if (!row) throw new Error('Mapping was not inserted');
  return row.id;
}

// ── statement coverage (R-BANK-07) ─────────────────────────────────────────

export type CoverageRow = typeof bankCoverageConfirmations.$inferSelect;

/** The periods of all imports of the workspace, by account; imports without a period are left out. */
export interface ImportPeriod {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  /** The periods of the statements of the file; `null`: the file covers `from … to`. */
  readonly statementPeriods: { from: string; to: string }[] | null;
  readonly rowsInvalid: number;
}

const statementPeriodsSchema = z.array(z.object({ from: dateSchema, to: dateSchema })).nullable();

export async function importPeriodsByAccount(ctx: Ctx): Promise<Map<string, ImportPeriod[]>> {
  const rows = await ctx.db
    .select({
      id: bankImports.id,
      accountId: bankImports.accountId,
      from: bankImports.periodFrom,
      to: bankImports.periodTo,
      statementPeriods: bankImports.statementPeriods,
      rowsInvalid: bankImports.rowsInvalid,
    })
    .from(bankImports)
    .where(
      and(
        eq(bankImports.workspaceId, ctx.workspaceId),
        sql`${bankImports.periodFrom} is not null and ${bankImports.periodTo} is not null`,
      ),
    );
  const byAccount = new Map<string, ImportPeriod[]>();
  for (const row of rows) {
    if (row.from === null || row.to === null) continue;
    const list = byAccount.get(row.accountId) ?? [];
    // A value the import did not write cannot be read: then the file counts as a whole.
    const parsed = statementPeriodsSchema.safeParse(row.statementPeriods);
    list.push({
      id: row.id,
      from: row.from,
      to: row.to,
      statementPeriods: parsed.success ? parsed.data : null,
      rowsInvalid: row.rowsInvalid,
    });
    byAccount.set(row.accountId, list);
  }
  return byAccount;
}

/** All confirmation rows (confirmed and withdrawn) of the workspace, oldest first. */
export async function coverageRows(ctx: Ctx): Promise<CoverageRow[]> {
  return ctx.db
    .select()
    .from(bankCoverageConfirmations)
    .where(eq(bankCoverageConfirmations.workspaceId, ctx.workspaceId))
    .orderBy(asc(bankCoverageConfirmations.createdAt), asc(bankCoverageConfirmations.id));
}

/** One row of the workspace (no lock: nobody may update a confirmation, so `FOR UPDATE` is refused). */
export async function findCoverageRow(ctx: Ctx, id: string): Promise<CoverageRow | null> {
  const [row] = await ctx.db
    .select()
    .from(bankCoverageConfirmations)
    .where(
      and(
        eq(bankCoverageConfirmations.workspaceId, ctx.workspaceId),
        eq(bankCoverageConfirmations.id, id),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** The row that took the confirmation back, if there is one. */
export async function findWithdrawalOf(
  ctx: Ctx,
  confirmationId: string,
): Promise<CoverageRow | null> {
  const [row] = await ctx.db
    .select()
    .from(bankCoverageConfirmations)
    .where(
      and(
        eq(bankCoverageConfirmations.workspaceId, ctx.workspaceId),
        eq(bankCoverageConfirmations.withdrawsId, confirmationId),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function insertCoverageRow(
  ctx: Ctx,
  values: {
    accountId: string;
    fromDate: string;
    toDate: string;
    kind: 'confirmed' | 'withdrawn';
    withdrawsId: string | null;
  },
): Promise<CoverageRow> {
  const [row] = await ctx.db
    .insert(bankCoverageConfirmations)
    .values({ ...values, workspaceId: ctx.workspaceId, createdBy: actorId(ctx) })
    .returning();
  if (!row) throw new Error('Coverage confirmation was not inserted');
  return row;
}

/** Whether the account has a movement booked from … to … (inclusive), imported or entered by hand. */
export async function hasMovementsBetween(
  ctx: Ctx,
  accountId: string,
  from: string,
  to: string,
): Promise<boolean> {
  const [row] = await ctx.db
    .select({ id: transactions.id })
    .from(transactions)
    .where(
      and(
        eq(transactions.workspaceId, ctx.workspaceId),
        eq(transactions.accountId, accountId),
        gte(transactions.bookingDate, from),
        lte(transactions.bookingDate, to),
      ),
    )
    .limit(1);
  return row !== undefined;
}
