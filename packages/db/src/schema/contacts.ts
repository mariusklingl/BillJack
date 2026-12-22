// Tables of the contacts module (docs/data-model.md §3). Only `apps/api/src/modules/contacts`
// reads and writes them. Contacts are archived, never deleted (CON-10).
import {
  CONTACT_CHANNEL_KINDS,
  CONTACT_KINDS,
  CONTACT_ROLES,
  FORMS_OF_ADDRESS,
  SALUTATIONS,
} from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, instant, tenantPolicy, updatedAt } from './_shared.ts';
import { users, workspaces } from './identity.ts';

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id);

const inList = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(', '));

export const contacts = pgTable(
  'contacts',
  {
    id: id(),
    workspaceId: workspaceId(),
    /** Customer number: from the range `contact`, set by hand, or none (suppliers). */
    number: text('number'),
    kind: text('kind', { enum: CONTACT_KINDS }).notNull(),
    roles: text('roles', { enum: CONTACT_ROLES })
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    salutation: text('salutation', { enum: SALUTATIONS }),
    title: text('title'),
    firstName: text('first_name'),
    lastName: text('last_name'),
    nameAddition: text('name_addition'),
    organizationName: text('organization_name'),
    parentOrganizationId: uuid('parent_organization_id').references((): AnyPgColumn => contacts.id),
    position: text('position'),
    /** `formal` = Sie, `informal` = Du in documents and mails. */
    formOfAddress: text('form_of_address', { enum: FORMS_OF_ADDRESS }).notNull().default('formal'),
    paymentTermDays: integer('payment_term_days'),
    isBusiness: boolean('is_business').notNull().default(false),
    vatId: text('vat_id'),
    notes: text('notes'),
    customFields: jsonb('custom_fields')
      .$type<Record<string, string>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    /** Prepared for later stages (CON-13): not part of the API yet. */
    defaultEinvoice: boolean('default_einvoice').notNull().default(false),
    buyerReference: text('buyer_reference'),
    debtorNo: text('debtor_no'),
    creditorNo: text('creditor_no'),
    /** Organization name or "First Last" – kept by the service for lists and sorting. */
    displayName: text('display_name').notNull(),
    /** Lower-case text the list searches in: names, number, cities, e-mail addresses. */
    searchText: text('search_text').notNull().default(''),
    archivedAt: instant('archived_at'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('contacts_workspace_number_unique').on(t.workspaceId, t.number),
    index('contacts_workspace_name_idx').on(t.workspaceId, t.displayName, t.id),
    index('contacts_workspace_parent_idx').on(t.workspaceId, t.parentOrganizationId),
    check('contacts_kind_check', sql`${t.kind} in (${inList(CONTACT_KINDS)})`),
    check('contacts_roles_check', sql`${t.roles} <@ array[${inList(CONTACT_ROLES)}]::text[]`),
    check(
      'contacts_salutation_check',
      sql`${t.salutation} is null or ${t.salutation} in (${inList(SALUTATIONS)})`,
    ),
    check(
      'contacts_form_of_address_check',
      sql`${t.formOfAddress} in (${inList(FORMS_OF_ADDRESS)})`,
    ),
    check(
      'contacts_payment_term_check',
      sql`${t.paymentTermDays} is null or ${t.paymentTermDays} between 0 and 365`,
    ),
    check(
      'contacts_name_check',
      sql`(${t.kind} = 'person' and ${t.lastName} is not null) or (${t.kind} = 'organization' and ${t.organizationName} is not null)`,
    ),
    check('contacts_parent_check', sql`${t.parentOrganizationId} is null or ${t.kind} = 'person'`),
    tenantPolicy(),
  ],
);

const contactId = () =>
  uuid('contact_id')
    .notNull()
    .references(() => contacts.id, { onDelete: 'cascade' });

export const contactAddresses = pgTable(
  'contact_addresses',
  {
    id: id(),
    workspaceId: workspaceId(),
    contactId: contactId(),
    label: text('label'),
    street: text('street').notNull(),
    addressAddition: text('address_addition'),
    zip: text('zip').notNull(),
    city: text('city').notNull(),
    /** ISO 3166-1 alpha-2 */
    country: text('country').notNull().default('DE'),
    isBilling: boolean('is_billing').notNull().default(false),
    sort: integer('sort').notNull().default(0),
  },
  (t) => [
    index('contact_addresses_contact_idx').on(t.workspaceId, t.contactId),
    uniqueIndex('contact_addresses_one_billing')
      .on(t.contactId)
      .where(sql`${t.isBilling}`),
    check('contact_addresses_country_check', sql`${t.country} ~ '^[A-Z]{2}$'`),
    tenantPolicy(),
  ],
);

export const contactChannels = pgTable(
  'contact_channels',
  {
    id: id(),
    workspaceId: workspaceId(),
    contactId: contactId(),
    kind: text('kind', { enum: CONTACT_CHANNEL_KINDS }).notNull(),
    value: text('value').notNull(),
    label: text('label'),
    isBillingEmail: boolean('is_billing_email').notNull().default(false),
    sort: integer('sort').notNull().default(0),
  },
  (t) => [
    index('contact_channels_contact_idx').on(t.workspaceId, t.contactId),
    uniqueIndex('contact_channels_one_billing_email')
      .on(t.contactId)
      .where(sql`${t.isBillingEmail}`),
    check('contact_channels_kind_check', sql`${t.kind} in (${inList(CONTACT_CHANNEL_KINDS)})`),
    check(
      'contact_channels_billing_email_check',
      sql`not ${t.isBillingEmail} or ${t.kind} = 'email'`,
    ),
    tenantPolicy(),
  ],
);

/** Bank accounts of a contact – used to match payments (CON-08). */
export const contactBankAccounts = pgTable(
  'contact_bank_accounts',
  {
    id: id(),
    workspaceId: workspaceId(),
    contactId: contactId(),
    /** Without spaces, upper case. */
    iban: text('iban').notNull(),
    holder: text('holder'),
  },
  (t) => [
    index('contact_bank_accounts_contact_idx').on(t.workspaceId, t.contactId),
    index('contact_bank_accounts_iban_idx').on(t.workspaceId, t.iban),
    check('contact_bank_accounts_iban_check', sql`${t.iban} ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'`),
    tenantPolicy(),
  ],
);
