// The form model of a contact: flat strings the fields can hold, a schema that checks them with
// the rules of the contract, and the two conversions to and from the API shapes.
import {
  CONTACT_ROLES,
  isValidIban,
  normalizeIban,
  type Contact,
  type ContactRole,
  type CreateContactRequest,
  type UpdateContactRequest,
} from '@billjack/contracts';
import { z } from 'zod';
import { contactText } from './contacts.messages.ts';

export const COUNTRY_DEFAULT = 'DE';

const addressRow = z.object({
  label: z.string(),
  street: z.string(),
  addressAddition: z.string(),
  zip: z.string(),
  city: z.string(),
  country: z.string(),
  isBilling: z.boolean(),
});

const channelRow = z.object({
  kind: z.enum(['email', 'phone', 'web']),
  value: z.string(),
  label: z.string(),
  isBillingEmail: z.boolean(),
});

const bankRow = z.object({ iban: z.string(), holder: z.string() });
const customRow = z.object({ label: z.string(), value: z.string() });

const filled = (value: string): boolean => value.trim() !== '';

export const contactFormSchema = z
  .object({
    kind: z.enum(['person', 'organization']),
    roles: z.array(z.enum(CONTACT_ROLES)),
    salutation: z.enum(['', 'mr', 'ms']),
    title: z.string().max(60),
    firstName: z.string().max(120),
    lastName: z.string().max(120),
    nameAddition: z.string().max(160),
    organizationName: z.string().max(200),
    parentOrganizationId: z.string(),
    position: z.string().max(120),
    formOfAddress: z.enum(['formal', 'informal']),
    number: z.string().max(40),
    addresses: z.array(addressRow).max(10),
    channels: z.array(channelRow).max(20),
    customerKind: z.enum(['business', 'private']),
    vatId: z.string().max(20),
    paymentTermDays: z.string(),
    bankAccounts: z.array(bankRow).max(5),
    notes: z.string().max(5000),
    customFields: z.array(customRow).max(20),
  })
  .superRefine((value, ctx) => {
    const issue = (path: (string | number)[], message: string) => {
      ctx.addIssue({ code: 'custom', path, message });
    };
    if (value.kind === 'person' && !filled(value.lastName)) {
      issue(['lastName'], contactText('needLastName'));
    }
    if (value.kind === 'organization' && !filled(value.organizationName)) {
      issue(['organizationName'], contactText('needOrganizationName'));
    }
    if (filled(value.number) && !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value.number.trim())) {
      issue(['number'], contactText('badNumber'));
    }
    if (filled(value.paymentTermDays)) {
      const days = Number(value.paymentTermDays.trim());
      if (!Number.isInteger(days) || days < 0 || days > 365) {
        issue(['paymentTermDays'], contactText('badTerm'));
      }
    }
    if (filled(value.vatId) && !/^[A-Za-z]{2}[A-Za-z0-9]{2,12}$/.test(value.vatId.trim())) {
      issue(['vatId'], contactText('badVatId'));
    }
    value.addresses.forEach((address, index) => {
      const any = [
        address.street,
        address.zip,
        address.city,
        address.addressAddition,
        address.label,
      ].some(filled);
      if (!any) return;
      for (const field of ['street', 'zip', 'city'] as const) {
        if (!filled(address[field]))
          issue(['addresses', index, field], contactText('needAddressPart'));
      }
      if (!/^[A-Za-z]{2}$/.test(address.country.trim())) {
        issue(['addresses', index, 'country'], contactText('badCountry'));
      }
    });
    value.channels.forEach((channel, index) => {
      if (
        channel.kind === 'email' &&
        filled(channel.value) &&
        !z.email().safeParse(channel.value.trim()).success
      ) {
        issue(['channels', index, 'value'], contactText('badEmail'));
      }
    });
    value.bankAccounts.forEach((account, index) => {
      if (filled(account.iban) && !isValidIban(normalizeIban(account.iban))) {
        issue(['bankAccounts', index, 'iban'], contactText('badIban'));
      }
    });
  });

export type ContactFormValues = z.infer<typeof contactFormSchema>;

export const emptyAddress = (isBilling = false): ContactFormValues['addresses'][number] => ({
  label: '',
  street: '',
  addressAddition: '',
  zip: '',
  city: '',
  country: COUNTRY_DEFAULT,
  isBilling,
});

export const emptyChannel = (
  kind: ContactFormValues['channels'][number]['kind'] = 'email',
): ContactFormValues['channels'][number] => ({
  kind,
  value: '',
  label: '',
  isBillingEmail: false,
});

export function defaultValues(contact?: Contact, name = ''): ContactFormValues {
  if (!contact) {
    return {
      kind: 'organization',
      roles: ['customer'],
      salutation: '',
      title: '',
      firstName: '',
      lastName: '',
      nameAddition: '',
      organizationName: name,
      parentOrganizationId: '',
      position: '',
      formOfAddress: 'formal',
      number: '',
      addresses: [emptyAddress(true)],
      channels: [{ ...emptyChannel('email'), isBillingEmail: true }, emptyChannel('phone')],
      customerKind: 'business',
      vatId: '',
      paymentTermDays: '',
      bankAccounts: [{ iban: '', holder: '' }],
      notes: '',
      customFields: [],
    };
  }
  return {
    kind: contact.kind,
    roles: contact.roles,
    salutation: contact.salutation ?? '',
    title: contact.title ?? '',
    firstName: contact.firstName ?? '',
    lastName: contact.lastName ?? '',
    nameAddition: contact.nameAddition ?? '',
    organizationName: contact.organizationName ?? '',
    parentOrganizationId: contact.parentOrganization?.id ?? '',
    position: contact.position ?? '',
    formOfAddress: contact.formOfAddress,
    number: contact.number ?? '',
    addresses:
      contact.addresses.length > 0
        ? contact.addresses.map((address) => ({
            label: address.label ?? '',
            street: address.street,
            addressAddition: address.addressAddition ?? '',
            zip: address.zip,
            city: address.city,
            country: address.country,
            isBilling: address.isBilling,
          }))
        : [emptyAddress(true)],
    channels:
      contact.channels.length > 0
        ? contact.channels.map((channel) => ({
            kind: channel.kind,
            value: channel.value,
            label: channel.label ?? '',
            isBillingEmail: channel.isBillingEmail,
          }))
        : [{ ...emptyChannel('email'), isBillingEmail: true }],
    customerKind: contact.isBusiness ? 'business' : 'private',
    vatId: contact.vatId ?? '',
    paymentTermDays: contact.paymentTermDays === null ? '' : String(contact.paymentTermDays),
    bankAccounts:
      contact.bankAccounts.length > 0
        ? contact.bankAccounts.map((account) => ({
            iban: account.iban,
            holder: account.holder ?? '',
          }))
        : [{ iban: '', holder: '' }],
    notes: contact.notes ?? '',
    customFields: Object.entries(contact.customFields).map(([label, value]) => ({ label, value })),
  };
}

const orNull = (value: string): string | null => {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

/** The request body for the API. Empty rows are dropped; person and organization fields are exclusive. */
export function toRequest(
  values: ContactFormValues,
  mode: 'create' | 'update',
): CreateContactRequest & UpdateContactRequest {
  const person = values.kind === 'person';
  const addresses = values.addresses
    .filter((address) =>
      [address.street, address.zip, address.city, address.addressAddition, address.label].some(
        filled,
      ),
    )
    .map((address) => ({
      label: orNull(address.label),
      street: address.street.trim(),
      addressAddition: orNull(address.addressAddition),
      zip: address.zip.trim(),
      city: address.city.trim(),
      country: address.country.trim().toUpperCase(),
      isBilling: address.isBilling,
    }));
  let billingEmailTaken = false;
  const channels = values.channels
    .filter((channel) => filled(channel.value))
    .map((channel) => {
      const billing = channel.kind === 'email' && channel.isBillingEmail && !billingEmailTaken;
      if (billing) billingEmailTaken = true;
      return {
        kind: channel.kind,
        value: channel.value.trim(),
        label: orNull(channel.label),
        isBillingEmail: billing,
      };
    });
  const customFields: Record<string, string> = {};
  for (const field of values.customFields) {
    if (filled(field.label)) customFields[field.label.trim()] = field.value.trim();
  }
  const number = orNull(values.number);
  return {
    kind: values.kind,
    roles: values.roles,
    salutation: person && values.salutation !== '' ? values.salutation : null,
    title: person ? orNull(values.title) : null,
    firstName: person ? orNull(values.firstName) : null,
    lastName: person ? orNull(values.lastName) : null,
    nameAddition: orNull(values.nameAddition),
    organizationName: person ? null : orNull(values.organizationName),
    parentOrganizationId: person ? orNull(values.parentOrganizationId) : null,
    position: person ? orNull(values.position) : null,
    formOfAddress: values.formOfAddress,
    paymentTermDays: filled(values.paymentTermDays) ? Number(values.paymentTermDays.trim()) : null,
    isBusiness: values.customerKind === 'business',
    vatId: orNull(values.vatId)?.toUpperCase() ?? null,
    notes: orNull(values.notes),
    customFields,
    addresses,
    channels,
    bankAccounts: values.bankAccounts
      .filter((account) => filled(account.iban))
      .map((account) => ({ iban: account.iban.trim(), holder: orNull(account.holder) })),
    // Create: no text = the next number of the range. Update: no text = the contact has no number.
    ...(mode === 'create' && number === null ? {} : { number }),
  };
}

export const ROLE_MESSAGE: Record<
  ContactRole,
  'roleCustomer' | 'roleSupplier' | 'rolePartner' | 'roleLead'
> = {
  customer: 'roleCustomer',
  supplier: 'roleSupplier',
  partner: 'rolePartner',
  lead: 'roleLead',
};
