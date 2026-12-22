import { z } from 'zod';
import {
  countryCodeSchema,
  ibanSchema,
  idSchema,
  instantSchema,
  nullableTextSchema,
  pageOf,
  pageQuerySchema,
  textSchema,
} from './common.ts';

// Contacts (CON-01…CON-11; screens SCR-60, SCR-61, SCR-62). Routes under `/api/v1/contacts`.
// Reading needs `read`, changing needs `write`.

export const CONTACT_KINDS = ['person', 'organization'] as const;
export const contactKindSchema = z.enum(CONTACT_KINDS);
export type ContactKind = z.infer<typeof contactKindSchema>;

export const CONTACT_ROLES = ['customer', 'supplier', 'partner', 'lead'] as const;
export const contactRoleSchema = z.enum(CONTACT_ROLES);
export type ContactRole = z.infer<typeof contactRoleSchema>;

export const SALUTATIONS = ['mr', 'ms'] as const;
export const salutationSchema = z.enum(SALUTATIONS);

/** How documents and mails address the contact: `formal` = Sie (default), `informal` = Du. */
export const FORMS_OF_ADDRESS = ['formal', 'informal'] as const;
export const formOfAddressSchema = z.enum(FORMS_OF_ADDRESS);
export type FormOfAddress = z.infer<typeof formOfAddressSchema>;

export const CONTACT_CHANNEL_KINDS = ['phone', 'email', 'web'] as const;
export const contactChannelKindSchema = z.enum(CONTACT_CHANNEL_KINDS);

// ── parts ────────────────────────────────────────────────────────────────────

const addressFields = {
  label: nullableTextSchema(60),
  street: textSchema(160),
  addressAddition: nullableTextSchema(160),
  zip: textSchema(16),
  city: textSchema(120),
  country: countryCodeSchema,
  /** At most one address of a contact is the billing address. */
  isBilling: z.boolean(),
};
export const contactAddressSchema = z.object({ id: idSchema, ...addressFields });
export type ContactAddress = z.infer<typeof contactAddressSchema>;

const channelFields = {
  kind: contactChannelKindSchema,
  value: textSchema(254),
  label: nullableTextSchema(60),
  /** At most one e-mail address of a contact receives the invoices. */
  isBillingEmail: z.boolean(),
};
export const contactChannelSchema = z.object({ id: idSchema, ...channelFields });
export type ContactChannel = z.infer<typeof contactChannelSchema>;

/** Bank account of the contact – helps to match payments (CON-08). */
export const contactBankAccountSchema = z.object({
  id: idSchema,
  iban: z.string(),
  holder: z.string().nullable(),
});
export type ContactBankAccount = z.infer<typeof contactBankAccountSchema>;

// ── write ────────────────────────────────────────────────────────────────────

const contactFields = z.object({
  kind: contactKindSchema,
  roles: z
    .array(contactRoleSchema)
    .max(CONTACT_ROLES.length)
    .refine((roles) => new Set(roles).size === roles.length, { message: 'Duplicate role' }),
  salutation: salutationSchema.nullable(),
  title: nullableTextSchema(60),
  firstName: nullableTextSchema(120),
  /** Required for a person. */
  lastName: nullableTextSchema(120),
  nameAddition: nullableTextSchema(160),
  /** Required for an organization. */
  organizationName: nullableTextSchema(200),
  /** A person may belong to an organization of the same workspace (CON-02). */
  parentOrganizationId: idSchema.nullable(),
  position: nullableTextSchema(120),
  formOfAddress: formOfAddressSchema,
  /** Overrides the default payment term of the company (CON-07). */
  paymentTermDays: z.number().int().min(0).max(365).nullable(),
  /** Business customer (matters for services abroad, R-RE-02). */
  isBusiness: z.boolean(),
  vatId: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}[A-Z0-9]{2,12}$/)
    .nullable(),
  notes: z.string().trim().max(5000).nullable(),
  /** Free additional fields (CON-11): label → value. */
  customFields: z
    .record(textSchema(60), z.string().trim().max(500))
    .refine((fields) => Object.keys(fields).length <= 20, { message: 'At most 20 fields' }),
  /** Sent as a whole: the stored lists are replaced. */
  addresses: z.array(z.object(addressFields)).max(10),
  channels: z.array(z.object(channelFields)).max(20),
  bankAccounts: z.array(z.object({ iban: ibanSchema, holder: nullableTextSchema(160) })).max(5),
});

type ContactFields = z.infer<typeof contactFields>;

const contactRules = (value: ContactFields, ctx: z.RefinementCtx) => {
  if (value.kind === 'person' && value.lastName === null) {
    ctx.addIssue({ code: 'custom', path: ['lastName'], message: 'A person needs a last name' });
  }
  if (value.kind === 'organization' && value.organizationName === null) {
    ctx.addIssue({
      code: 'custom',
      path: ['organizationName'],
      message: 'An organization needs a name',
    });
  }
  if (value.kind === 'organization' && value.parentOrganizationId !== null) {
    ctx.addIssue({
      code: 'custom',
      path: ['parentOrganizationId'],
      message: 'Only a person belongs to an organization',
    });
  }
  if (value.addresses.filter((address) => address.isBilling).length > 1) {
    ctx.addIssue({ code: 'custom', path: ['addresses'], message: 'One billing address at most' });
  }
  if (value.channels.filter((channel) => channel.isBillingEmail).length > 1) {
    ctx.addIssue({ code: 'custom', path: ['channels'], message: 'One billing e-mail at most' });
  }
  value.channels.forEach((channel, index) => {
    if (channel.isBillingEmail && channel.kind !== 'email') {
      ctx.addIssue({
        code: 'custom',
        path: ['channels', index, 'isBillingEmail'],
        message: 'Only an e-mail address can receive invoices',
      });
    }
    if (channel.kind === 'email' && !z.email().safeParse(channel.value).success) {
      ctx.addIssue({
        code: 'custom',
        path: ['channels', index, 'value'],
        message: 'Invalid e-mail',
      });
    }
  });
};

const contactNumberSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/);

/**
 * `POST /contacts`. `number`: left out → the next number of the range `contact` (R-NUM-01/02);
 * `null` → the contact has no number (typical for suppliers); a text → taken as it is, refused
 * with `CONTACT_NUMBER_TAKEN` when it exists.
 */
export const createContactRequestSchema = contactFields
  .extend({ number: contactNumberSchema.nullable().optional() })
  .superRefine(contactRules);
export type CreateContactRequest = z.infer<typeof createContactRequestSchema>;

/** `PATCH /contacts/:id` – the whole record. `number` left out keeps the current one. */
export const updateContactRequestSchema = contactFields
  .extend({ number: contactNumberSchema.nullable().optional() })
  .superRefine(contactRules);
export type UpdateContactRequest = z.infer<typeof updateContactRequestSchema>;

// `POST /contacts/:id/archive` and `POST /contacts/:id/unarchive` take no body (CON-10).

// ── read ─────────────────────────────────────────────────────────────────────

/** `GET /contacts/:id` */
export const contactSchema = z.object({
  id: idSchema,
  number: z.string().nullable(),
  kind: contactKindSchema,
  roles: z.array(contactRoleSchema),
  /** Organization name, or "First Last" of a person – what lists and documents show. */
  displayName: z.string(),
  salutation: salutationSchema.nullable(),
  title: z.string().nullable(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  nameAddition: z.string().nullable(),
  organizationName: z.string().nullable(),
  parentOrganization: z.object({ id: idSchema, displayName: z.string() }).nullable(),
  position: z.string().nullable(),
  formOfAddress: formOfAddressSchema,
  paymentTermDays: z.number().int().nullable(),
  isBusiness: z.boolean(),
  vatId: z.string().nullable(),
  notes: z.string().nullable(),
  customFields: z.record(z.string(), z.string()),
  addresses: z.array(contactAddressSchema),
  channels: z.array(contactChannelSchema),
  bankAccounts: z.array(contactBankAccountSchema),
  archivedAt: instantSchema.nullable(),
  createdAt: instantSchema,
  updatedAt: instantSchema,
});
export type Contact = z.infer<typeof contactSchema>;

export const contactListItemSchema = z.object({
  id: idSchema,
  number: z.string().nullable(),
  kind: contactKindSchema,
  roles: z.array(contactRoleSchema),
  displayName: z.string(),
  /** City of the billing address, else of the first address. */
  city: z.string().nullable(),
  billingEmail: z.string().nullable(),
  archived: z.boolean(),
});
export type ContactListItem = z.infer<typeof contactListItemSchema>;

export const CONTACT_SORTS = ['name', '-name', 'number', '-number'] as const;

/** `GET /contacts` – search over name, number, city and e-mail. */
export const contactListQuerySchema = pageQuerySchema.extend({
  q: z.string().trim().max(200).optional(),
  role: contactRoleSchema.optional(),
  kind: contactKindSchema.optional(),
  archived: z.enum(['exclude', 'only', 'include']).default('exclude'),
  sort: z.enum(CONTACT_SORTS).default('name'),
});
export type ContactListQuery = z.infer<typeof contactListQuerySchema>;

export const contactListResponseSchema = pageOf(contactListItemSchema).extend({
  /** Number of contacts per role tab under the current search (archived excluded). */
  counts: z.object({
    all: z.number().int().min(0),
    customer: z.number().int().min(0),
    supplier: z.number().int().min(0),
    partner: z.number().int().min(0),
    lead: z.number().int().min(0),
  }),
});

/**
 * The recipient as a document stores it when it is finalized (snapshot): later changes of the
 * contact never alter an old document. Built by `contacts/public.ts` (`getBillingRecipient`).
 */
export const billingRecipientSchema = z.object({
  contactId: idSchema,
  number: z.string().nullable(),
  /** First line of the address block: the organization, or the person. */
  name: z.string(),
  /** "z. Hd. Tobias Lenz" – the person when the invoice goes to an organization. */
  contactPerson: z.string().nullable(),
  /** Street, addition, "zip city"; the country line only abroad is added by the document. */
  addressLines: z.array(z.string()),
  country: countryCodeSchema.nullable(),
  isBusiness: z.boolean(),
  vatId: z.string().nullable(),
  email: z.string().nullable(),
  formOfAddress: formOfAddressSchema,
  /** The whole greeting: "Guten Tag Herr Lenz" / "Hallo Mira" / "Guten Tag". */
  greeting: z.string(),
  paymentTermDays: z.number().int().nullable(),
});
export type BillingRecipient = z.infer<typeof billingRecipientSchema>;

export const CONTACT_ERROR_CODES = [
  /** A manually set number exists already in this workspace. */
  'CONTACT_NUMBER_TAKEN',
  /** `parentOrganizationId` is not an organization of this workspace (or the contact itself). */
  'CONTACT_PARENT_INVALID',
] as const;
export type ContactErrorCode = (typeof CONTACT_ERROR_CODES)[number];
