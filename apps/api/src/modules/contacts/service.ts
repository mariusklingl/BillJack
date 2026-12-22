// Application logic of contacts: validates what the schema cannot, keeps `display_name` and
// `search_text`, takes numbers from the range, emits one event per change (same transaction).
import {
  contactEvents,
  type Contact,
  type ContactListItem,
  type ContactListQuery,
  type ContactRole,
  type CreateContactRequest,
  type UpdateContactRequest,
} from '@billjack/contracts';
import { buildSearchText, contactDisplayName, searchWords } from '@billjack/domain';
import { AppError, conflict, notFound, numbering, type Ctx } from '../../kernel/index.ts';
import { decodeCursor, encodeCursor } from './cursor.ts';
import * as repo from './repo.ts';

type ContactInput = CreateContactRequest | UpdateContactRequest;

const UNIQUE_VIOLATION = '23505';

const hasCode = (value: unknown, code: string): boolean =>
  typeof value === 'object' && value !== null && 'code' in value && value.code === code;

/** The driver error may sit one or two levels down in the ORM's error. */
function isUniqueViolation(error: unknown): boolean {
  return (
    hasCode(error, UNIQUE_VIOLATION) ||
    (error instanceof Error && hasCode(error.cause, UNIQUE_VIOLATION))
  );
}

const numberTaken = (): AppError =>
  conflict('CONTACT_NUMBER_TAKEN', 'This contact number is already used');

const parentInvalid = (message: string): AppError =>
  new AppError(422, 'CONTACT_PARENT_INVALID', message);

function scalarFields(input: ContactInput, number: string | null, displayName: string) {
  const cities = input.addresses.map((address) => address.city);
  const emails = input.channels.filter((c) => c.kind === 'email').map((c) => c.value);
  return {
    number,
    kind: input.kind,
    roles: input.roles,
    salutation: input.salutation,
    title: input.title,
    firstName: input.firstName,
    lastName: input.lastName,
    nameAddition: input.nameAddition,
    organizationName: input.organizationName,
    parentOrganizationId: input.parentOrganizationId,
    position: input.position,
    formOfAddress: input.formOfAddress,
    paymentTermDays: input.paymentTermDays,
    isBusiness: input.isBusiness,
    vatId: input.vatId,
    notes: input.notes,
    customFields: input.customFields,
    displayName,
    searchText: buildSearchText({
      displayName,
      number,
      firstName: input.firstName,
      lastName: input.lastName,
      organizationName: input.organizationName,
      cities,
      emails,
    }),
  };
}

async function assertParentValid(
  ctx: Ctx,
  input: ContactInput,
  selfId: string | null,
): Promise<void> {
  if (input.parentOrganizationId !== null) {
    if (input.parentOrganizationId === selfId) {
      throw parentInvalid('A contact cannot belong to itself');
    }
    if (!(await repo.isOrganization(ctx, input.parentOrganizationId))) {
      throw parentInvalid('The organization does not exist');
    }
  }
  if (selfId !== null && input.kind === 'person' && (await repo.hasMembers(ctx, selfId))) {
    throw parentInvalid('Persons belong to this organization');
  }
}

export async function createContact(ctx: Ctx, input: CreateContactRequest): Promise<Contact> {
  await assertParentValid(ctx, input, null);
  let number: string | null;
  if (input.number === undefined) {
    // A number that came with an import is stepped over, not handed out twice.
    number = (
      await numbering.next(ctx, 'contact', {
        isTaken: (candidate) => repo.numberExists(ctx, candidate, null),
      })
    ).formatted;
  } else {
    number = input.number;
    if (number !== null && (await repo.numberExists(ctx, number, null))) throw numberTaken();
  }
  const displayName = contactDisplayName(input);
  let id: string;
  try {
    id = await repo.insertContact(ctx, scalarFields(input, number, displayName));
  } catch (error) {
    if (isUniqueViolation(error)) throw numberTaken();
    throw error;
  }
  await repo.replaceChildren(ctx, id, input);
  await ctx.emit(
    contactEvents.ContactCreated,
    { contactId: id, kind: input.kind, roles: input.roles },
    {
      entity: { type: 'contact', id },
      summary: `Kontakt ${displayName}${number ? ` (${number})` : ''} angelegt`,
    },
  );
  return await requireContact(ctx, id);
}

export async function requireContact(ctx: Ctx, id: string): Promise<Contact> {
  const contact = await repo.loadContact(ctx, id);
  if (!contact) throw notFound('Contact');
  return contact;
}

/** Fields that differ, for the event and the audit log. Free texts are not copied there. */
function changes(before: Contact, after: Contact): Record<string, { from: unknown; to: unknown }> {
  const diff: Record<string, { from: unknown; to: unknown }> = {};
  const plain = [
    'number',
    'kind',
    'displayName',
    'salutation',
    'title',
    'firstName',
    'lastName',
    'nameAddition',
    'organizationName',
    'position',
    'formOfAddress',
    'paymentTermDays',
    'isBusiness',
  ] as const;
  for (const field of plain) {
    if (before[field] !== after[field]) diff[field] = { from: before[field], to: after[field] };
  }
  if (JSON.stringify(before.roles) !== JSON.stringify(after.roles)) {
    diff['roles'] = { from: before.roles, to: after.roles };
  }
  if (before.parentOrganization?.id !== after.parentOrganization?.id) {
    diff['parentOrganizationId'] = {
      from: before.parentOrganization?.id ?? null,
      to: after.parentOrganization?.id ?? null,
    };
  }
  const redacted = 'geändert';
  const stripIds = <Part extends { id: string }>(parts: readonly Part[]) =>
    JSON.stringify(parts.map(({ id: _id, ...rest }) => rest));
  const sensitive = [
    ['vatId', before.vatId, after.vatId],
    ['notes', before.notes, after.notes],
    ['customFields', JSON.stringify(before.customFields), JSON.stringify(after.customFields)],
    ['addresses', stripIds(before.addresses), stripIds(after.addresses)],
    ['channels', stripIds(before.channels), stripIds(after.channels)],
    ['bankAccounts', stripIds(before.bankAccounts), stripIds(after.bankAccounts)],
  ] as const;
  for (const [field, was, now] of sensitive) {
    if (was !== now) diff[field] = { from: null, to: redacted };
  }
  return diff;
}

export async function updateContact(
  ctx: Ctx,
  id: string,
  input: UpdateContactRequest,
): Promise<Contact> {
  const before = await requireContact(ctx, id);
  await assertParentValid(ctx, input, id);
  let number = before.number;
  if (input.number !== undefined && input.number !== before.number) {
    number = input.number;
    if (number !== null && (await repo.numberExists(ctx, number, id))) throw numberTaken();
  }
  const displayName = contactDisplayName(input);
  try {
    await repo.updateContact(ctx, id, scalarFields(input, number, displayName));
  } catch (error) {
    if (isUniqueViolation(error)) throw numberTaken();
    throw error;
  }
  await repo.replaceChildren(ctx, id, input);
  const after = await requireContact(ctx, id);
  const diff = changes(before, after);
  const fields = Object.keys(diff);
  if (fields.length > 0) {
    await ctx.emit(
      contactEvents.ContactUpdated,
      { contactId: id, fields },
      { entity: { type: 'contact', id }, summary: `Kontakt ${displayName} geändert`, diff },
    );
  }
  return after;
}

export async function archiveContact(ctx: Ctx, id: string): Promise<Contact> {
  const contact = await requireContact(ctx, id);
  if (contact.archivedAt !== null) return contact;
  await repo.setArchivedAt(ctx, id, ctx.clock.now());
  await ctx.emit(
    contactEvents.ContactArchived,
    { contactId: id },
    { entity: { type: 'contact', id }, summary: `Kontakt ${contact.displayName} archiviert` },
  );
  return await requireContact(ctx, id);
}

export async function unarchiveContact(ctx: Ctx, id: string): Promise<Contact> {
  const contact = await requireContact(ctx, id);
  if (contact.archivedAt === null) return contact;
  await repo.setArchivedAt(ctx, id, null);
  await ctx.emit(
    contactEvents.ContactUnarchived,
    { contactId: id },
    {
      entity: { type: 'contact', id },
      summary: `Kontakt ${contact.displayName} wiederhergestellt`,
    },
  );
  return await requireContact(ctx, id);
}

export async function listContacts(ctx: Ctx, query: ContactListQuery) {
  const filter: repo.ListFilter = {
    words: searchWords(query.q ?? ''),
    role: query.role,
    kind: query.kind,
    archived: query.archived,
  };
  const cursor = query.cursor ? decodeCursor(query.cursor, query.sort) : null;
  // One after the other: all queries of a request share the connection of its transaction.
  const rows = await repo.listRows(ctx, filter, query.sort, cursor, query.limit + 1);
  const counts = await repo.countByRole(ctx, filter);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  const items: ContactListItem[] = await repo.listItems(ctx, page);
  return {
    items,
    ...(rows.length > query.limit && last
      ? { nextCursor: encodeCursor(repo.cursorOf(last, query.sort), query.sort) }
      : {}),
    counts,
  };
}

export interface ContactOption {
  readonly id: string;
  readonly number: string | null;
  readonly kind: 'person' | 'organization';
  readonly displayName: string;
  readonly roles: ContactRole[];
}

export const optionOf = (row: repo.ContactRow): ContactOption => ({
  id: row.id,
  number: row.number,
  kind: row.kind,
  displayName: row.displayName,
  roles: row.roles,
});
