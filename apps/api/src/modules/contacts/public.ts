// What other modules may use from contacts (invoices, receipts, bank matching).
import type { BillingRecipient, Contact, ContactRole } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import { normalizeIban } from '@billjack/contracts';
import { buildBillingRecipient, searchWords } from '@billjack/domain';
import { notFound, type Ctx } from '../../kernel/index.ts';
import * as repo from './repo.ts';
import { createContact, optionOf, type ContactOption } from './service.ts';

export type { ContactOption };

/** Creates a contact exactly as `POST /contacts` does (number range, events, search index). */
export { createContact };

/** The contact, archived ones too; `null` if unknown in this workspace. */
export function getContact(ctx: Ctx, id: string): Promise<Contact | null> {
  return repo.loadContact(ctx, id);
}

export interface ContactSearch {
  readonly q: string;
  readonly role?: ContactRole;
  readonly limit: number;
}

/** For pickers: active contacts matching every word of `q`; archived ones never. */
export async function searchContacts(ctx: Ctx, search: ContactSearch): Promise<ContactOption[]> {
  const rows = await repo.searchRows(
    ctx,
    searchWords(search.q),
    search.role,
    Math.min(Math.max(search.limit, 1), 100),
  );
  return rows.map(optionOf);
}

/** Contacts with this IBAN (spaces and case do not matter), archived ones included. */
export async function findContactsByIban(ctx: Ctx, iban: string): Promise<ContactOption[]> {
  const rows = await repo.rowsByIban(ctx, normalizeIban(iban));
  return rows.map(optionOf);
}

/**
 * IDs of the contacts (archived ones too) that have exactly this e-mail address – the whole
 * address, not its domain; case and surrounding spaces do not matter. Read-only; for the inbox's
 * sender filter.
 */
export async function findContactIdsByEmail(ctx: Ctx, address: string): Promise<string[]> {
  const wanted = address.trim().toLowerCase();
  if (wanted === '' || !wanted.includes('@')) return [];
  const rows = await ctx.db
    .selectDistinct({ contactId: schema.contactChannels.contactId })
    .from(schema.contactChannels)
    .where(
      and(
        eq(schema.contactChannels.workspaceId, ctx.workspaceId),
        eq(schema.contactChannels.kind, 'email'),
        eq(sql`lower(trim(${schema.contactChannels.value}))`, wanted),
      ),
    )
    .orderBy(asc(schema.contactChannels.contactId));
  return rows.map((row) => row.contactId);
}

/** The recipient of a document as a snapshot; archived contacts work, too. */
export async function getBillingRecipient(ctx: Ctx, contactId: string): Promise<BillingRecipient> {
  const contact = await repo.loadContact(ctx, contactId);
  if (!contact) throw notFound('Contact');
  const parent = contact.parentOrganization
    ? await repo.loadContact(ctx, contact.parentOrganization.id)
    : null;
  return buildBillingRecipient(contact, parent);
}

/** Ids of the workspace's contacts (archived ones too) after `after`, at most `limit` – for the search index. */
export function listContactIds(ctx: Ctx, after: string | null, limit: number): Promise<string[]> {
  return repo.idPage(ctx, after, Math.min(Math.max(limit, 1), 500));
}

export interface ContactKey {
  readonly id: string;
  readonly number: string | null;
  readonly displayName: string;
  /** The zip of the first address, or `null`. */
  readonly zip: string | null;
}

/** What the data takeover compares against: number, name and zip of every contact (archived too). */
export async function listContactKeys(ctx: Ctx): Promise<ContactKey[]> {
  const contacts = await ctx.db
    .select({
      id: schema.contacts.id,
      number: schema.contacts.number,
      displayName: schema.contacts.displayName,
    })
    .from(schema.contacts)
    .where(eq(schema.contacts.workspaceId, ctx.workspaceId))
    .orderBy(asc(schema.contacts.id));
  const addresses = await ctx.db
    .select({
      contactId: schema.contactAddresses.contactId,
      zip: schema.contactAddresses.zip,
      sort: schema.contactAddresses.sort,
    })
    .from(schema.contactAddresses)
    .where(eq(schema.contactAddresses.workspaceId, ctx.workspaceId))
    .orderBy(asc(schema.contactAddresses.sort), asc(schema.contactAddresses.id));
  const zips = new Map<string, string>();
  for (const address of addresses) {
    if (!zips.has(address.contactId)) zips.set(address.contactId, address.zip);
  }
  return contacts.map((contact) => ({ ...contact, zip: zips.get(contact.id) ?? null }));
}

/** Whether any contact has a number – the start value of the range is fixed from then on (R-NUM-05). */
export async function hasNumberedContacts(ctx: Ctx): Promise<boolean> {
  const [row] = await ctx.db
    .select({ id: schema.contacts.id })
    .from(schema.contacts)
    .where(and(eq(schema.contacts.workspaceId, ctx.workspaceId), isNotNull(schema.contacts.number)))
    .limit(1);
  return row !== undefined;
}
