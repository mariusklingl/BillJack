// The only place with database access of the offers module. Every query filters by the workspace
// of the context; row-level security is the second line. A finalized offer is changed here only in
// status, sending mark, decision and invoice link – the trigger of `offers_guards` refuses the rest.
import type { Discount, FileRef, OfferListTab, OfferStatus } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, asc, count, desc, eq, lt, or, sql, type SQL } from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';

const { offers, offerItems, files } = schema;

export type OfferRow = typeof offers.$inferSelect;
export type OfferItemRow = typeof offerItems.$inferSelect;
export type OfferValues = Omit<
  typeof offers.$inferInsert,
  'id' | 'workspaceId' | 'createdAt' | 'updatedAt' | 'createdBy'
>;
export type ItemValues = Omit<
  typeof offerItems.$inferInsert,
  'id' | 'workspaceId' | 'offerId' | 'createdAt' | 'updatedAt'
>;

const inWorkspace = (ctx: Ctx, id: string) =>
  and(eq(offers.workspaceId, ctx.workspaceId), eq(offers.id, id));

// ── quantities and discounts (as the invoices store them) ───────────────────────────────────

/** `1500` → `'1.500'`, `-250` → `'-0.250'` (numeric(12,3), no floating point on the way). */
export function quantityOf(milli: number): string {
  const sign = milli < 0 ? '-' : '';
  const absolute = Math.abs(milli);
  return `${sign}${String(Math.trunc(absolute / 1000))}.${String(absolute % 1000).padStart(3, '0')}`;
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

// ── single offer ────────────────────────────────────────────────────────────────────────────

/** The row; with `lock`, held `FOR UPDATE` until the transaction ends. */
export async function findRow(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<OfferRow | null> {
  const query = ctx.db.select().from(offers).where(inWorkspace(ctx, id)).limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

/** Whether an offer of the workspace carries `number` already (R-NUM-01: never twice). */
export async function numberInUse(ctx: Ctx, number: string): Promise<boolean> {
  const [row] = await ctx.db
    .select({ id: offers.id })
    .from(offers)
    .where(and(eq(offers.workspaceId, ctx.workspaceId), eq(offers.number, number)))
    .limit(1);
  return row !== undefined;
}

/** The newer version that replaces `id` (draft or finalized), if there is one. */
export async function findNextVersion(ctx: Ctx, id: string): Promise<OfferRow | null> {
  const [row] = await ctx.db
    .select()
    .from(offers)
    .where(and(eq(offers.workspaceId, ctx.workspaceId), eq(offers.previousOfferId, id)))
    .limit(1);
  return row ?? null;
}

/** The offer an invoice was created from, if any. */
export async function findByInvoice(ctx: Ctx, invoiceId: string): Promise<OfferRow | null> {
  const [row] = await ctx.db
    .select()
    .from(offers)
    .where(and(eq(offers.workspaceId, ctx.workspaceId), eq(offers.invoiceId, invoiceId)))
    .limit(1);
  return row ?? null;
}

export async function loadItems(ctx: Ctx, offerId: string): Promise<OfferItemRow[]> {
  return ctx.db
    .select()
    .from(offerItems)
    .where(and(eq(offerItems.workspaceId, ctx.workspaceId), eq(offerItems.offerId, offerId)))
    .orderBy(asc(offerItems.position));
}

// CONTRACT-GAP: `FilesService` has no metadata lookup (as in the invoices module): the `FileRef`
// is read from `files` (metadata only, never the storage key).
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

export async function insertOffer(ctx: Ctx, values: OfferValues): Promise<string> {
  const actor = ctx.actor;
  const [row] = await ctx.db
    .insert(offers)
    .values({
      ...values,
      workspaceId: ctx.workspaceId,
      createdBy: actor.kind === 'job' ? null : actor.userId,
    })
    .returning({ id: offers.id });
  if (!row) throw new Error('Offer was not inserted');
  return row.id;
}

/** Changes an offer; the trigger refuses whatever a finalized offer may not change. */
export async function updateOffer(
  ctx: Ctx,
  id: string,
  values: Partial<OfferValues>,
): Promise<void> {
  await ctx.db
    .update(offers)
    .set({ ...values, updatedAt: ctx.clock.now() })
    .where(inWorkspace(ctx, id));
}

/** Replaces the items of a draft as a whole, in the given order. */
export async function replaceItems(
  ctx: Ctx,
  offerId: string,
  items: readonly ItemValues[],
): Promise<void> {
  await ctx.db
    .delete(offerItems)
    .where(and(eq(offerItems.workspaceId, ctx.workspaceId), eq(offerItems.offerId, offerId)));
  if (items.length === 0) return;
  await ctx.db
    .insert(offerItems)
    .values(items.map((item) => ({ ...item, workspaceId: ctx.workspaceId, offerId })));
}

/** Deletes a draft with its items; the trigger refuses a finalized offer. */
export async function deleteDraft(ctx: Ctx, id: string): Promise<void> {
  await replaceItems(ctx, id, []);
  await ctx.db.delete(offers).where(inWorkspace(ctx, id));
}

// ── lists ───────────────────────────────────────────────────────────────────────────────────

/** `like` patterns: the user's words are searched for literally. */
const escapeLike = (word: string): string => word.replace(/[\\%_]/g, (char) => `\\${char}`);

export interface ListFilter {
  readonly words: readonly string[];
  readonly contactId?: string | undefined;
}

function filterConditions(filter: ListFilter): SQL[] {
  const conditions: SQL[] = [];
  if (filter.contactId !== undefined) conditions.push(eq(offers.contactId, filter.contactId));
  for (const word of filter.words) {
    conditions.push(sql`${offers.searchText} like ${`%${escapeLike(word)}%`} escape '\\'`);
  }
  return conditions;
}

/** `open` with the last valid day before today. */
const expired = (today: string): SQL =>
  sql`${offers.status} = 'open' and ${offers.validUntil} < ${today}`;

function tabCondition(tab: OfferListTab, today: string): SQL | undefined {
  switch (tab) {
    case 'all':
      return undefined;
    case 'expired':
      return expired(today);
    case 'open':
      return sql`${offers.status} = 'open' and ${offers.validUntil} >= ${today}`;
    default:
      return eq(offers.status, tab satisfies OfferStatus);
  }
}

export interface PageCursor {
  readonly createdAt: Date;
  readonly id: string;
}

export type ListRow = Pick<
  OfferRow,
  | 'id'
  | 'status'
  | 'number'
  | 'version'
  | 'contactId'
  | 'recipient'
  | 'subject'
  | 'offerDate'
  | 'validUntil'
  | 'grossCents'
  | 'sentAt'
  | 'invoiceId'
  | 'createdAt'
  | 'updatedAt'
>;

/** Newest first (by creation), `limit` rows after `cursor`. */
export async function listRows(
  ctx: Ctx,
  filter: ListFilter,
  tab: OfferListTab,
  today: string,
  cursor: PageCursor | null,
  limit: number,
): Promise<ListRow[]> {
  const conditions: Array<SQL | undefined> = [
    eq(offers.workspaceId, ctx.workspaceId),
    ...filterConditions(filter),
    tabCondition(tab, today),
  ];
  if (cursor) {
    conditions.push(
      or(
        lt(offers.createdAt, cursor.createdAt),
        and(eq(offers.createdAt, cursor.createdAt), lt(offers.id, cursor.id)),
      ),
    );
  }
  return ctx.db
    .select({
      id: offers.id,
      status: offers.status,
      number: offers.number,
      version: offers.version,
      contactId: offers.contactId,
      recipient: offers.recipient,
      subject: offers.subject,
      offerDate: offers.offerDate,
      validUntil: offers.validUntil,
      grossCents: offers.grossCents,
      sentAt: offers.sentAt,
      invoiceId: offers.invoiceId,
      createdAt: offers.createdAt,
      updatedAt: offers.updatedAt,
    })
    .from(offers)
    .where(and(...conditions))
    .orderBy(desc(offers.createdAt), desc(offers.id))
    .limit(limit);
}

/** How many offers each tab shows. */
export async function countByTab(
  ctx: Ctx,
  filter: ListFilter,
  tab: OfferListTab,
  today: string,
): Promise<number> {
  const [row] = await ctx.db
    .select({ value: count() })
    .from(offers)
    .where(
      and(
        eq(offers.workspaceId, ctx.workspaceId),
        ...filterConditions(filter),
        tabCondition(tab, today),
      ),
    );
  return row?.value ?? 0;
}

/** Open offers whose last valid day lies between `from` and `to` (both inclusive). */
export async function expiringRows(ctx: Ctx, from: string, to: string): Promise<OfferRow[]> {
  return ctx.db
    .select()
    .from(offers)
    .where(
      and(
        eq(offers.workspaceId, ctx.workspaceId),
        eq(offers.status, 'open'),
        sql`${offers.validUntil} between ${from} and ${to}`,
      ),
    )
    .orderBy(asc(offers.validUntil), asc(offers.id));
}
