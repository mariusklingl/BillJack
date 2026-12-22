// The only place with database access of the invoices module. Every query filters by the
// workspace of the context; row-level security is the second line. Finalized rows are never
// changed here except for `status`, `open_cents` and `first_sent_at` (R-RE-04) – the trigger of
// migration 0009 refuses anything else.
import type {
  Discount,
  DocumentKind,
  FileRef,
  InvoiceListQuery,
  InvoiceListTab,
  InvoiceStatus,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, lte, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Ctx } from '../../kernel/index.ts';

const { invoices, invoiceItems, files } = schema;

export type InvoiceRow = typeof invoices.$inferSelect;
export type InvoiceItemRow = typeof invoiceItems.$inferSelect;
export type InvoiceValues = Omit<
  typeof invoices.$inferInsert,
  'id' | 'workspaceId' | 'createdAt' | 'updatedAt' | 'createdBy'
>;
export type ItemValues = Omit<
  typeof invoiceItems.$inferInsert,
  'id' | 'workspaceId' | 'invoiceId' | 'createdAt' | 'updatedAt'
>;

const inWorkspace = (ctx: Ctx, id: string) =>
  and(eq(invoices.workspaceId, ctx.workspaceId), eq(invoices.id, id));

// ── quantities and discounts ────────────────────────────────────────────────────────────────

/** `1500` → `'1.500'`, `-250` → `'-0.250'` (numeric(12,3), no floating point on the way). */
export function quantityOf(milli: number): string {
  const sign = milli < 0 ? '-' : '';
  const absolute = Math.abs(milli);
  const whole = Math.trunc(absolute / 1000);
  return `${sign}${String(whole)}.${String(absolute % 1000).padStart(3, '0')}`;
}

/** `'1.500'` → `1500`, `'-0.250'` → `-250`, `'3'` → `3000`. */
export function milliOf(quantity: string): number {
  const negative = quantity.startsWith('-');
  const [whole = '0', fraction = ''] = quantity.replace(/^[-+]/, '').split('.');
  const value = Number(whole) * 1000 + Number(fraction.padEnd(3, '0').slice(0, 3));
  return negative ? -value : value;
}

export function discountOf(
  type: 'percent' | 'amount' | null,
  value: number | null,
): Discount | null {
  if (type === null || value === null) return null;
  return type === 'percent' ? { type, basisPoints: value } : { type, cents: value };
}

export function discountColumns(discount: Discount | null): {
  type: 'percent' | 'amount' | null;
  value: number | null;
} {
  if (discount === null) return { type: null, value: null };
  return discount.type === 'percent'
    ? { type: 'percent', value: discount.basisPoints }
    : { type: 'amount', value: discount.cents };
}

// ── single invoice ──────────────────────────────────────────────────────────────────────────

/** The row; with `lock`, held `FOR UPDATE` until the transaction ends. */
export async function findRow(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<InvoiceRow | null> {
  const query = ctx.db.select().from(invoices).where(inWorkspace(ctx, id)).limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

/** Whether a document of this kind carries the number already (one taken over from another program). */
export async function numberInUse(
  ctx: Ctx,
  kind: InvoiceRow['kind'],
  number: string,
): Promise<boolean> {
  const [row] = await ctx.db
    .select({ id: invoices.id })
    .from(invoices)
    .where(
      and(
        eq(invoices.workspaceId, ctx.workspaceId),
        eq(invoices.kind, kind),
        eq(invoices.number, number),
      ),
    )
    .limit(1);
  return row !== undefined;
}

export async function loadItems(ctx: Ctx, invoiceId: string): Promise<InvoiceItemRow[]> {
  return ctx.db
    .select()
    .from(invoiceItems)
    .where(
      and(eq(invoiceItems.workspaceId, ctx.workspaceId), eq(invoiceItems.invoiceId, invoiceId)),
    )
    .orderBy(asc(invoiceItems.position));
}

// CONTRACT-GAP: `FilesService` has no metadata lookup; reading the PDF only to describe it would
// load and hash the whole file on every `GET`. The `FileRef` is read from `files` (metadata only,
// never the storage key) – as the settings module does for the logo.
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

export async function insertInvoice(ctx: Ctx, values: InvoiceValues): Promise<string> {
  const actor = ctx.actor;
  const [row] = await ctx.db
    .insert(invoices)
    .values({
      ...values,
      workspaceId: ctx.workspaceId,
      createdBy: actor.kind === 'job' ? null : actor.userId,
    })
    .returning({ id: invoices.id });
  if (!row) throw new Error('Invoice was not inserted');
  return row.id;
}

/** Changes a draft; the trigger refuses it once the invoice is finalized. */
export async function updateInvoice(
  ctx: Ctx,
  id: string,
  values: Partial<InvoiceValues>,
): Promise<void> {
  await ctx.db
    .update(invoices)
    .set({ ...values, updatedAt: ctx.clock.now() })
    .where(inWorkspace(ctx, id));
}

/** Replaces the items of a draft as a whole, in the given order. */
export async function replaceItems(
  ctx: Ctx,
  invoiceId: string,
  items: readonly ItemValues[],
): Promise<void> {
  await ctx.db
    .delete(invoiceItems)
    .where(
      and(eq(invoiceItems.workspaceId, ctx.workspaceId), eq(invoiceItems.invoiceId, invoiceId)),
    );
  if (items.length === 0) return;
  await ctx.db
    .insert(invoiceItems)
    .values(items.map((item) => ({ ...item, workspaceId: ctx.workspaceId, invoiceId })));
}

/** Deletes a draft with its items; the trigger refuses a finalized invoice. */
export async function deleteDraft(ctx: Ctx, id: string): Promise<void> {
  await replaceItems(ctx, id, []);
  await ctx.db.delete(invoices).where(inWorkspace(ctx, id));
}

/** Only what may change after finalizing: open amount and status (R-RE-07). */
export async function setOpenAmount(
  ctx: Ctx,
  id: string,
  openCents: number,
  status: InvoiceStatus,
): Promise<void> {
  await ctx.db
    .update(invoices)
    .set({ openCents, status, updatedAt: ctx.clock.now() })
    .where(inWorkspace(ctx, id));
}

/** Sets the first sending once (R-RE-09). */
export async function setFirstSentAt(ctx: Ctx, id: string, at: Date): Promise<void> {
  await ctx.db
    .update(invoices)
    .set({ firstSentAt: at, updatedAt: ctx.clock.now() })
    .where(and(inWorkspace(ctx, id), sql`${invoices.firstSentAt} is null`));
}

/** The finalized document of a kind with the latest date (R-RE-08). */
export async function lastFinalized(
  ctx: Ctx,
  kind: DocumentKind,
): Promise<{ date: string; number: string } | null> {
  const [row] = await ctx.db
    .select({ date: invoices.invoiceDate, number: invoices.number })
    .from(invoices)
    .where(
      and(
        eq(invoices.workspaceId, ctx.workspaceId),
        eq(invoices.kind, kind),
        isNotNull(invoices.finalizedAt),
      ),
    )
    // R-RE-08: the invoice with the latest date – not the one finalized last: after a backdated
    // invoice the next one is still measured against the latest date.
    .orderBy(desc(invoices.invoiceDate), desc(invoices.finalizedAt), desc(invoices.id))
    .limit(1);
  return row?.date && row.number ? { date: row.date, number: row.number } : null;
}

/**
 * R-KU-07: what is still open of finalized, not cancelled invoices taxable in Germany – whatever
 * their invoice date (an invoice of December still open in January counts). What corrections
 * credited is already taken off the open amount; written-off rests are no longer open.
 */
export async function openReceivablesCents(ctx: Ctx): Promise<number> {
  const [row] = await ctx.db
    .select({ open: sql<string>`coalesce(sum(${invoices.openCents}), 0)::text` })
    .from(invoices)
    .where(
      and(
        eq(invoices.workspaceId, ctx.workspaceId),
        eq(invoices.kind, 'invoice'),
        isNotNull(invoices.finalizedAt),
        sql`${invoices.status} <> 'cancelled'`,
        eq(invoices.taxableDomestic, true),
      ),
    );
  return Number(row?.open ?? 0);
}

/** Number and date of the invoices that corrections refer to. */
export async function originsOf(
  ctx: Ctx,
  ids: readonly string[],
): Promise<Map<string, { number: string | null; invoiceDate: string | null }>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.db
    .select({ id: invoices.id, number: invoices.number, invoiceDate: invoices.invoiceDate })
    .from(invoices)
    .where(and(eq(invoices.workspaceId, ctx.workspaceId), inArray(invoices.id, [...ids])));
  return new Map(rows.map((row) => [row.id, row]));
}

// ── lists ───────────────────────────────────────────────────────────────────────────────────

/** `like` patterns: the user's words are searched for literally. */
const escapeLike = (word: string): string => word.replace(/[\\%_]/g, (char) => `\\${char}`);

export interface ListFilter {
  readonly kind: DocumentKind;
  readonly words: readonly string[];
  readonly contactId?: string | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}

const overdue = (today: string): SQL =>
  sql`(${invoices.status} in ('open', 'partially_paid') and ${invoices.dueDate} < ${today}::date)`;

function tabCondition(tab: InvoiceListTab, today: string): SQL | undefined {
  if (tab === 'all') return undefined;
  if (tab === 'overdue') return overdue(today);
  return eq(invoices.status, tab);
}

function filterCondition(ctx: Ctx, filter: ListFilter): SQL | undefined {
  return and(
    eq(invoices.workspaceId, ctx.workspaceId),
    eq(invoices.kind, filter.kind),
    ...filter.words.map(
      (word) => sql`${invoices.searchText} like ${`%${escapeLike(word)}%`} escape '\\'`,
    ),
    filter.contactId ? eq(invoices.contactId, filter.contactId) : undefined,
    filter.from ? gte(invoices.invoiceDate, filter.from) : undefined,
    filter.to ? lte(invoices.invoiceDate, filter.to) : undefined,
  );
}

export interface PageCursor {
  readonly value: string;
  readonly id: string;
}

type Sort = InvoiceListQuery['sort'];
type SortKey = 'date' | 'number' | 'due' | 'gross';

const SORTS: Record<Sort, { key: SortKey; descending: boolean }> = {
  date: { key: 'date', descending: false },
  '-date': { key: 'date', descending: true },
  number: { key: 'number', descending: false },
  '-number': { key: 'number', descending: true },
  due: { key: 'due', descending: false },
  '-due': { key: 'due', descending: true },
  gross: { key: 'gross', descending: false },
  '-gross': { key: 'gross', descending: true },
};

/**
 * The sort value of a row as text. Drafts without a date sort by their last change after every
 * date (`z…`), so the newest-first list starts with them. Numbers sort by length first, so
 * `RE-999` comes before `RE-1000`.
 */
function sortValue(key: Exclude<SortKey, 'gross'>): SQL<string> {
  switch (key) {
    case 'date':
      return sql<string>`(case when ${invoices.invoiceDate} is null
        then 'z' || to_char(${invoices.updatedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')
        else ${invoices.invoiceDate}::text end)`;
    case 'number':
      return sql<string>`(case when ${invoices.number} is null then ''
        else lpad(length(${invoices.number})::text, 4, '0') || ${invoices.number} end)`;
    case 'due':
      return sql<string>`coalesce(${invoices.dueDate}::text, '')`;
  }
}

export interface ListRow {
  readonly id: string;
  readonly kind: DocumentKind;
  readonly status: InvoiceStatus;
  readonly number: string | null;
  readonly contactId: string | null;
  readonly recipientName: string | null;
  readonly subject: string | null;
  readonly invoiceDate: string | null;
  readonly dueDate: string | null;
  readonly grossCents: number;
  readonly openCents: number;
  readonly finalizedAt: Date | null;
  readonly firstSentAt: Date | null;
  readonly updatedAt: Date;
  readonly sortValue: string;
}

const listColumns = {
  id: invoices.id,
  kind: invoices.kind,
  status: invoices.status,
  number: invoices.number,
  contactId: invoices.contactId,
  recipientName: sql<string | null>`nullif(${invoices.recipient}->>'name', '')`,
  subject: invoices.subject,
  invoiceDate: invoices.invoiceDate,
  dueDate: invoices.dueDate,
  grossCents: invoices.grossCents,
  openCents: invoices.openCents,
  finalizedAt: invoices.finalizedAt,
  firstSentAt: invoices.firstSentAt,
  updatedAt: invoices.updatedAt,
};

/** One page in the order of `sort`, with `id` as the second key; `limit + 1` tells "more". */
export async function listRows(
  ctx: Ctx,
  filter: ListFilter,
  tab: InvoiceListTab,
  today: string,
  sort: Sort,
  cursor: PageCursor | null,
  limit: number,
): Promise<ListRow[]> {
  const { key, descending } = SORTS[sort];
  const value: SQL = key === 'gross' ? sql`${invoices.grossCents}` : sortValue(key);
  const cursorValue =
    key === 'gross' ? sql`${cursor?.value ?? '0'}::bigint` : sql`${cursor?.value ?? ''}`;
  const after = cursor
    ? descending
      ? sql`(${value}, ${invoices.id}) < (${cursorValue}, ${cursor.id}::uuid)`
      : sql`(${value}, ${invoices.id}) > (${cursorValue}, ${cursor.id}::uuid)`
    : undefined;
  const order = descending ? desc : asc;
  return ctx.db
    .select({ ...listColumns, sortValue: sql<string>`(${value})::text` })
    .from(invoices)
    .where(and(filterCondition(ctx, filter), tabCondition(tab, today), after))
    .orderBy(order(value), order(invoices.id))
    .limit(limit);
}

/** Counts per tab and the open and overdue sums of finalized invoices (INV-01). */
export async function summary(ctx: Ctx, filter: ListFilter, today: string) {
  const count = (condition: SQL | undefined) =>
    condition === undefined
      ? sql<number>`count(*)::int`
      : sql<number>`(count(*) filter (where ${condition}))::int`;
  const [row] = await ctx.db
    .select({
      all: count(undefined),
      draft: count(tabCondition('draft', today)),
      open: count(tabCondition('open', today)),
      overdue: count(tabCondition('overdue', today)),
      partially_paid: count(tabCondition('partially_paid', today)),
      paid: count(tabCondition('paid', today)),
      cancelled: count(tabCondition('cancelled', today)),
      openCents: sql<string>`(coalesce(sum(${invoices.openCents}) filter (where ${invoices.finalizedAt} is not null), 0))::text`,
      overdueCents: sql<string>`(coalesce(sum(${invoices.openCents}) filter (where ${overdue(today)}), 0))::text`,
    })
    .from(invoices)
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
    openCents: Number(row?.openCents ?? 0),
    overdueCents: Number(row?.overdueCents ?? 0),
  };
}

export interface ExportRow extends Omit<ListRow, 'sortValue'> {
  readonly recipientNumber: string | null;
  readonly placeOfSupply: InvoiceRow['placeOfSupply'];
}

/** Finalized invoices of the filter for the CSV export, oldest first. */
export async function exportRows(
  ctx: Ctx,
  filter: ListFilter,
  tab: InvoiceListTab,
  today: string,
): Promise<ExportRow[]> {
  return ctx.db
    .select({
      ...listColumns,
      recipientNumber: sql<string | null>`nullif(${invoices.recipient}->>'number', '')`,
      placeOfSupply: invoices.placeOfSupply,
    })
    .from(invoices)
    .where(
      and(filterCondition(ctx, filter), tabCondition(tab, today), isNotNull(invoices.finalizedAt)),
    )
    .orderBy(asc(invoices.invoiceDate), asc(invoices.number), asc(invoices.id))
    .limit(50_000);
}

/** Finalized invoices with an open amount (for the bank matching of the allocation). */
export async function openRows(
  ctx: Ctx,
  filter: { kind: DocumentKind; contactId?: string | undefined },
): Promise<ListRow[]> {
  return ctx.db
    .select({ ...listColumns, sortValue: sql<string>`''` })
    .from(invoices)
    .where(
      and(
        eq(invoices.workspaceId, ctx.workspaceId),
        eq(invoices.kind, filter.kind),
        inArray(invoices.status, ['open', 'partially_paid']),
        filter.contactId ? eq(invoices.contactId, filter.contactId) : undefined,
      ),
    )
    .orderBy(asc(invoices.dueDate), asc(invoices.id))
    .limit(1000);
}

// ── corrections ──────────────────────────────────────────────────────────

/** The corrections of an invoice, oldest first; with `finalizedOnly` the drafts are left out. */
export async function correctionsOf(
  ctx: Ctx,
  invoiceId: string,
  options: { finalizedOnly?: boolean } = {},
): Promise<InvoiceRow[]> {
  return ctx.db
    .select()
    .from(invoices)
    .where(
      and(
        eq(invoices.workspaceId, ctx.workspaceId),
        eq(invoices.kind, 'correction'),
        eq(invoices.correctsInvoiceId, invoiceId),
        options.finalizedOnly ? isNotNull(invoices.finalizedAt) : undefined,
      ),
    )
    .orderBy(asc(invoices.finalizedAt), asc(invoices.createdAt), asc(invoices.id));
}

/** What finalized corrections credited of an invoice (≥ 0). */
export async function creditedOf(ctx: Ctx, invoiceId: string): Promise<number> {
  const [row] = await ctx.db
    .select({ credited: sql<string>`coalesce(sum(-${invoices.grossCents}), 0)::text` })
    .from(invoices)
    .where(
      and(
        eq(invoices.workspaceId, ctx.workspaceId),
        eq(invoices.kind, 'correction'),
        eq(invoices.correctsInvoiceId, invoiceId),
        isNotNull(invoices.finalizedAt),
      ),
    );
  return Number(row?.credited ?? 0);
}

export type CorrectionListTab = 'all' | 'draft' | 'refund_due' | 'settled';

export interface CorrectionListFilter {
  readonly words: readonly string[];
  readonly invoiceId?: string | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}

export interface CorrectionListRow extends ListRow {
  readonly correctsInvoiceId: string | null;
  readonly correctionKind: InvoiceRow['correctionKind'];
  readonly invoiceNumber: string | null;
}

function correctionTabCondition(tab: CorrectionListTab): SQL | undefined {
  switch (tab) {
    case 'all':
      return undefined;
    case 'draft':
      return eq(invoices.status, 'draft');
    case 'refund_due':
      return inArray(invoices.status, ['open', 'partially_paid']);
    case 'settled':
      return eq(invoices.status, 'paid');
  }
}

/** One page of corrections, newest first (drafts first), with the number of their invoice. */
export async function correctionListRows(
  ctx: Ctx,
  filter: CorrectionListFilter,
  tab: CorrectionListTab,
  cursor: PageCursor | null,
  limit: number,
): Promise<CorrectionListRow[]> {
  const origin = alias(invoices, 'origin');
  const value = sortValue('date');
  return ctx.db
    .select({
      ...listColumns,
      sortValue: sql<string>`(${value})::text`,
      correctsInvoiceId: invoices.correctsInvoiceId,
      correctionKind: invoices.correctionKind,
      invoiceNumber: origin.number,
    })
    .from(invoices)
    .innerJoin(
      origin,
      and(eq(origin.workspaceId, invoices.workspaceId), eq(origin.id, invoices.correctsInvoiceId)),
    )
    .where(
      and(
        filterCondition(ctx, { kind: 'correction', ...filter }),
        filter.invoiceId ? eq(invoices.correctsInvoiceId, filter.invoiceId) : undefined,
        correctionTabCondition(tab),
        cursor
          ? sql`(${value}, ${invoices.id}) < (${cursor.value}, ${cursor.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(value), desc(invoices.id))
    .limit(limit);
}

// ── reports ──────────────────────────────────────────────────────────────

/** Drafts (invoices and corrections) with an invoice date between `from` and `to`. */
export async function countDraftsDated(ctx: Ctx, from: string, to: string): Promise<number> {
  const [row] = await ctx.db
    .select({ count: sql<number>`count(*)::int` })
    .from(invoices)
    .where(
      and(
        eq(invoices.workspaceId, ctx.workspaceId),
        eq(invoices.status, 'draft'),
        gte(invoices.invoiceDate, from),
        lte(invoices.invoiceDate, to),
      ),
    );
  return row?.count ?? 0;
}

/** Ids of finalized invoices and corrections in id order, after `after` (rebuild of the search). */
export async function finalizedIdPage(
  ctx: Ctx,
  after: string | null,
  limit: number,
): Promise<string[]> {
  const rows = await ctx.db
    .select({ id: invoices.id })
    .from(invoices)
    .where(
      and(
        eq(invoices.workspaceId, ctx.workspaceId),
        isNotNull(invoices.finalizedAt),
        after === null ? undefined : gt(invoices.id, after),
      ),
    )
    .orderBy(asc(invoices.id))
    .limit(limit);
  return rows.map((row) => row.id);
}

// ── e-invoices (INV-20) ───────────────────────────────────────────────────

export type EInvoiceRow = typeof schema.invoiceEInvoices.$inferSelect;

export async function findEInvoice(ctx: Ctx, invoiceId: string): Promise<EInvoiceRow | null> {
  const table = schema.invoiceEInvoices;
  const [row] = await ctx.db
    .select()
    .from(table)
    .where(
      and(
        eq(table.workspaceId, ctx.workspaceId),
        eq(table.invoiceId, invoiceId),
        eq(table.format, 'xrechnung_cii'),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function insertEInvoice(
  ctx: Ctx,
  values: { invoiceId: string; formatVersion: string; fileId: string; sha256: string },
): Promise<EInvoiceRow> {
  const actor = ctx.actor;
  const [row] = await ctx.db
    .insert(schema.invoiceEInvoices)
    .values({
      ...values,
      workspaceId: ctx.workspaceId,
      format: 'xrechnung_cii',
      createdBy: actor.kind === 'job' ? null : actor.userId,
    })
    .returning();
  if (!row) throw new Error('E-invoice was not inserted');
  return row;
}
