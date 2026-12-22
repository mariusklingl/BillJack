// The only place with database access of the contacts module. Every query filters by the
// workspace of the context; row-level security is the second line.
import type {
  Contact,
  ContactAddress,
  ContactBankAccount,
  ContactChannel,
  ContactListItem,
  ContactListQuery,
  ContactRole,
} from '@billjack/contracts';
import { CONTACT_ROLES } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, ne, sql, type SQL } from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';

const { contacts, contactAddresses, contactChannels, contactBankAccounts } = schema;

export type ContactRow = typeof contacts.$inferSelect;
export type ContactInsert = Omit<
  typeof contacts.$inferInsert,
  'id' | 'workspaceId' | 'createdAt' | 'updatedAt' | 'createdBy'
>;

export interface ChildrenInput {
  readonly addresses: readonly Omit<ContactAddress, 'id'>[];
  readonly channels: readonly Omit<ContactChannel, 'id'>[];
  readonly bankAccounts: readonly { iban: string; holder: string | null }[];
}

const inWorkspace = (ctx: Ctx, id: string) =>
  and(eq(contacts.workspaceId, ctx.workspaceId), eq(contacts.id, id));

// ── single contact ───────────────────────────────────────────────────────────

export async function findRow(ctx: Ctx, id: string): Promise<ContactRow | null> {
  const [row] = await ctx.db.select().from(contacts).where(inWorkspace(ctx, id)).limit(1);
  return row ?? null;
}

/** The contact with its parts and the organization of a person; `null` if unknown here. */
export async function loadContact(ctx: Ctx, id: string): Promise<Contact | null> {
  const row = await findRow(ctx, id);
  if (!row) return null;
  // One after the other: all queries of a request share the connection of its transaction.
  const addresses = await ctx.db
    .select()
    .from(contactAddresses)
    .where(
      and(eq(contactAddresses.workspaceId, ctx.workspaceId), eq(contactAddresses.contactId, id)),
    )
    .orderBy(asc(contactAddresses.sort), asc(contactAddresses.id));
  const channels = await ctx.db
    .select()
    .from(contactChannels)
    .where(and(eq(contactChannels.workspaceId, ctx.workspaceId), eq(contactChannels.contactId, id)))
    .orderBy(asc(contactChannels.sort), asc(contactChannels.id));
  const bankAccounts = await ctx.db
    .select()
    .from(contactBankAccounts)
    .where(
      and(
        eq(contactBankAccounts.workspaceId, ctx.workspaceId),
        eq(contactBankAccounts.contactId, id),
      ),
    )
    .orderBy(asc(contactBankAccounts.id));
  const parent = row.parentOrganizationId ? await findRow(ctx, row.parentOrganizationId) : null;
  return {
    id: row.id,
    number: row.number,
    kind: row.kind,
    roles: row.roles,
    displayName: row.displayName,
    salutation: row.salutation,
    title: row.title,
    firstName: row.firstName,
    lastName: row.lastName,
    nameAddition: row.nameAddition,
    organizationName: row.organizationName,
    parentOrganization: parent ? { id: parent.id, displayName: parent.displayName } : null,
    position: row.position,
    formOfAddress: row.formOfAddress,
    paymentTermDays: row.paymentTermDays,
    isBusiness: row.isBusiness,
    vatId: row.vatId,
    notes: row.notes,
    customFields: row.customFields,
    addresses: addresses.map((a) => ({
      id: a.id,
      label: a.label,
      street: a.street,
      addressAddition: a.addressAddition,
      zip: a.zip,
      city: a.city,
      country: a.country,
      isBilling: a.isBilling,
    })),
    channels: channels.map((c) => ({
      id: c.id,
      kind: c.kind,
      value: c.value,
      label: c.label,
      isBillingEmail: c.isBillingEmail,
    })),
    bankAccounts: bankAccounts.map((b): ContactBankAccount => ({
      id: b.id,
      iban: b.iban,
      holder: b.holder,
    })),
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function numberExists(
  ctx: Ctx,
  number: string,
  exceptId: string | null,
): Promise<boolean> {
  const [row] = await ctx.db
    .select({ id: contacts.id })
    .from(contacts)
    .where(
      and(
        eq(contacts.workspaceId, ctx.workspaceId),
        eq(contacts.number, number),
        exceptId ? ne(contacts.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  return row !== undefined;
}

export async function insertContact(ctx: Ctx, values: ContactInsert): Promise<string> {
  const actor = ctx.actor;
  const [row] = await ctx.db
    .insert(contacts)
    .values({
      ...values,
      workspaceId: ctx.workspaceId,
      createdBy: actor.kind === 'user' ? actor.userId : null,
    })
    .returning({ id: contacts.id });
  if (!row) throw new Error('Contact was not inserted');
  return row.id;
}

export async function updateContact(ctx: Ctx, id: string, values: ContactInsert): Promise<void> {
  await ctx.db
    .update(contacts)
    .set({ ...values, updatedAt: ctx.clock.now() })
    .where(inWorkspace(ctx, id));
}

export async function setArchivedAt(ctx: Ctx, id: string, at: Date | null): Promise<void> {
  await ctx.db
    .update(contacts)
    .set({ archivedAt: at, updatedAt: ctx.clock.now() })
    .where(inWorkspace(ctx, id));
}

/** Replaces addresses, channels and bank accounts as a whole. */
export async function replaceChildren(
  ctx: Ctx,
  contactId: string,
  children: ChildrenInput,
): Promise<void> {
  const own = { workspaceId: ctx.workspaceId, contactId };
  await ctx.db
    .delete(contactAddresses)
    .where(
      and(
        eq(contactAddresses.workspaceId, ctx.workspaceId),
        eq(contactAddresses.contactId, contactId),
      ),
    );
  await ctx.db
    .delete(contactChannels)
    .where(
      and(
        eq(contactChannels.workspaceId, ctx.workspaceId),
        eq(contactChannels.contactId, contactId),
      ),
    );
  await ctx.db
    .delete(contactBankAccounts)
    .where(
      and(
        eq(contactBankAccounts.workspaceId, ctx.workspaceId),
        eq(contactBankAccounts.contactId, contactId),
      ),
    );
  if (children.addresses.length > 0) {
    await ctx.db
      .insert(contactAddresses)
      .values(children.addresses.map((a, sort) => ({ ...own, ...a, sort })));
  }
  if (children.channels.length > 0) {
    await ctx.db
      .insert(contactChannels)
      .values(children.channels.map((c, sort) => ({ ...own, ...c, sort })));
  }
  if (children.bankAccounts.length > 0) {
    await ctx.db
      .insert(contactBankAccounts)
      .values(children.bankAccounts.map((b) => ({ ...own, ...b })));
  }
}

/** True when `id` is an organization of this workspace. */
export async function isOrganization(ctx: Ctx, id: string): Promise<boolean> {
  const [row] = await ctx.db
    .select({ id: contacts.id })
    .from(contacts)
    .where(and(inWorkspace(ctx, id), eq(contacts.kind, 'organization')))
    .limit(1);
  return row !== undefined;
}

/** True when persons belong to the organization. */
export async function hasMembers(ctx: Ctx, organizationId: string): Promise<boolean> {
  const [row] = await ctx.db
    .select({ id: contacts.id })
    .from(contacts)
    .where(
      and(
        eq(contacts.workspaceId, ctx.workspaceId),
        eq(contacts.parentOrganizationId, organizationId),
      ),
    )
    .limit(1);
  return row !== undefined;
}

// ── lists ────────────────────────────────────────────────────────────────────

/** `like` patterns: the user's words are searched for literally. */
const escapeLike = (word: string): string => word.replace(/[\\%_]/g, (char) => `\\${char}`);

function searchCondition(words: readonly string[]): SQL | undefined {
  if (words.length === 0) return undefined;
  return and(
    ...words.map((word) => sql`${contacts.searchText} like ${`%${escapeLike(word)}%`} escape '\\'`),
  );
}

export interface ListFilter {
  readonly words: readonly string[];
  readonly role?: ContactRole | undefined;
  readonly kind?: 'person' | 'organization' | undefined;
  readonly archived: ContactListQuery['archived'];
}

function listCondition(ctx: Ctx, filter: ListFilter, includeRole: boolean): SQL | undefined {
  return and(
    eq(contacts.workspaceId, ctx.workspaceId),
    searchCondition(filter.words),
    includeRole && filter.role ? sql`${filter.role} = any(${contacts.roles})` : undefined,
    filter.kind ? eq(contacts.kind, filter.kind) : undefined,
    filter.archived === 'exclude' ? isNull(contacts.archivedAt) : undefined,
    filter.archived === 'only' ? isNotNull(contacts.archivedAt) : undefined,
  );
}

export interface PageCursor {
  readonly value: string;
  readonly id: string;
}

type SortKey = 'name' | 'number';

/** Sorting by name uses the index (workspace, display_name, id); numbers sort without one. */
const SORTS: Record<ContactListQuery['sort'], { key: SortKey; descending: boolean }> = {
  name: { key: 'name', descending: false },
  '-name': { key: 'name', descending: true },
  number: { key: 'number', descending: false },
  '-number': { key: 'number', descending: true },
};

const sortColumn = (key: SortKey): SQL =>
  key === 'name' ? sql`${contacts.displayName}` : sql`coalesce(${contacts.number}, '')`;

export function cursorOf(row: ContactRow, sort: ContactListQuery['sort']): PageCursor {
  return {
    value: SORTS[sort].key === 'name' ? row.displayName : (row.number ?? ''),
    id: row.id,
  };
}

/** The page query (not run yet), so a test can ask the database for its plan. */
export function listQuery(
  ctx: Ctx,
  filter: ListFilter,
  sort: ContactListQuery['sort'],
  cursor: PageCursor | null,
  limit: number,
) {
  const { key, descending } = SORTS[sort];
  const column = sortColumn(key);
  const after = cursor
    ? descending
      ? sql`(${column}, ${contacts.id}) < (${cursor.value}, ${cursor.id}::uuid)`
      : sql`(${column}, ${contacts.id}) > (${cursor.value}, ${cursor.id}::uuid)`
    : undefined;
  const order = descending ? desc : asc;
  return ctx.db
    .select()
    .from(contacts)
    .where(and(listCondition(ctx, filter, true), after))
    .orderBy(order(column), order(contacts.id))
    .limit(limit);
}

export function listRows(
  ctx: Ctx,
  filter: ListFilter,
  sort: ContactListQuery['sort'],
  cursor: PageCursor | null,
  limit: number,
): Promise<ContactRow[]> {
  return listQuery(ctx, filter, sort, cursor, limit);
}

/** Number of contacts per role tab under the search (archived excluded unless asked). */
export async function countByRole(
  ctx: Ctx,
  filter: ListFilter,
): Promise<Record<'all' | ContactRole, number>> {
  const roleCounts = CONTACT_ROLES.map(
    (role) => sql<number>`count(*) filter (where ${role} = any(${contacts.roles}))::int`,
  );
  const [row] = await ctx.db
    .select({
      all: sql<number>`count(*)::int`,
      customer: roleCounts[0] ?? sql<number>`0`,
      supplier: roleCounts[1] ?? sql<number>`0`,
      partner: roleCounts[2] ?? sql<number>`0`,
      lead: roleCounts[3] ?? sql<number>`0`,
    })
    .from(contacts)
    .where(listCondition(ctx, { ...filter, role: undefined }, false));
  return row ?? { all: 0, customer: 0, supplier: 0, partner: 0, lead: 0 };
}

/** City of the billing (else first) address and billing (else first) e-mail of each contact. */
export async function listItems(ctx: Ctx, rows: readonly ContactRow[]): Promise<ContactListItem[]> {
  const ids = rows.map((row) => row.id);
  if (ids.length === 0) return [];
  const addresses = await ctx.db
    .select()
    .from(contactAddresses)
    .where(
      and(
        eq(contactAddresses.workspaceId, ctx.workspaceId),
        inArray(contactAddresses.contactId, ids),
      ),
    )
    .orderBy(desc(contactAddresses.isBilling), asc(contactAddresses.sort));
  const channels = await ctx.db
    .select()
    .from(contactChannels)
    .where(
      and(
        eq(contactChannels.workspaceId, ctx.workspaceId),
        inArray(contactChannels.contactId, ids),
        eq(contactChannels.kind, 'email'),
      ),
    )
    .orderBy(desc(contactChannels.isBillingEmail), asc(contactChannels.sort));
  const cityOf = new Map<string, string>();
  for (const address of addresses) {
    if (!cityOf.has(address.contactId)) cityOf.set(address.contactId, address.city);
  }
  const emailOf = new Map<string, string>();
  for (const channel of channels) {
    if (!emailOf.has(channel.contactId)) emailOf.set(channel.contactId, channel.value);
  }
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    kind: row.kind,
    roles: row.roles,
    displayName: row.displayName,
    city: cityOf.get(row.id) ?? null,
    billingEmail: emailOf.get(row.id) ?? null,
    archived: row.archivedAt !== null,
  }));
}

/** Active contacts for pickers: by words, optionally one role. */
export async function searchRows(
  ctx: Ctx,
  words: readonly string[],
  role: ContactRole | undefined,
  limit: number,
): Promise<ContactRow[]> {
  return ctx.db
    .select()
    .from(contacts)
    .where(listCondition(ctx, { words, role, archived: 'exclude' }, true))
    .orderBy(asc(contacts.displayName), asc(contacts.id))
    .limit(limit);
}

/** Contacts (archived ones too) that have the IBAN; `iban` is already normalized. */
export async function rowsByIban(ctx: Ctx, iban: string): Promise<ContactRow[]> {
  const matches = await ctx.db
    .select({ contactId: contactBankAccounts.contactId })
    .from(contactBankAccounts)
    .where(
      and(eq(contactBankAccounts.workspaceId, ctx.workspaceId), eq(contactBankAccounts.iban, iban)),
    );
  const ids = [...new Set(matches.map((match) => match.contactId))];
  if (ids.length === 0) return [];
  return ctx.db
    .select()
    .from(contacts)
    .where(and(eq(contacts.workspaceId, ctx.workspaceId), inArray(contacts.id, ids)))
    .orderBy(asc(contacts.displayName), asc(contacts.id));
}

/** Ids of the workspace's contacts in id order, after `after` (the index rebuild of the search). */
export async function idPage(ctx: Ctx, after: string | null, limit: number): Promise<string[]> {
  const rows = await ctx.db
    .select({ id: contacts.id })
    .from(contacts)
    .where(
      and(
        eq(contacts.workspaceId, ctx.workspaceId),
        after === null ? undefined : gt(contacts.id, after),
      ),
    )
    .orderBy(asc(contacts.id))
    .limit(limit);
  return rows.map((row) => row.id);
}
