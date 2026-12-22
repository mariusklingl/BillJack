// Contacts from a CSV file (MIG-01). One line makes one contact: an organization when a company
// name is mapped, otherwise a person. A line is a duplicate when its customer number exists (or
// appeared earlier in the file) or – without a number – when a contact of the same name and zip
// exists: a second run over the same file creates nothing.
import {
  createContactRequestSchema,
  type CreateContactRequest,
  type ImportMapping,
} from '@billjack/contracts';
import { z } from 'zod';
import type { ContactKey } from '../contacts/public.ts';
import { cellOf, normalizedName } from './csv-table.ts';
import { create, duplicate, invalid, type LineResult, type Planned } from './rows.ts';
import type { CsvRecord } from '@billjack/domain';

const NUMBER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,39}$/u;
const VAT_ID_PATTERN = /^[A-Z]{2}[A-Z0-9]{2,12}$/u;
const COUNTRY_NAMES: Record<string, string> = {
  deutschland: 'DE',
  germany: 'DE',
  österreich: 'AT',
  oesterreich: 'AT',
  austria: 'AT',
  schweiz: 'CH',
  switzerland: 'CH',
};

function countryOf(text: string | null): string | null {
  if (text === null) return 'DE';
  const known = COUNTRY_NAMES[text.toLowerCase()];
  if (known !== undefined) return known;
  return /^[A-Za-z]{2}$/u.test(text) ? text.toUpperCase() : null;
}

/** "Anna Beispiel" → first name "Anna", last name "Beispiel"; one word is a last name. */
function splitName(text: string): { firstName: string | null; lastName: string } {
  const at = text.lastIndexOf(' ');
  if (at < 0) return { firstName: null, lastName: text };
  return { firstName: text.slice(0, at).trim() || null, lastName: text.slice(at + 1).trim() };
}

function request(
  record: CsvRecord,
  mapping: ImportMapping,
): CreateContactRequest | { readonly reason: Parameters<typeof invalid>[0] } {
  const text = (field: string): string | null => cellOf(record, mapping, field);
  const organizationName = text('organizationName');
  let firstName = text('firstName');
  let lastName = text('lastName');
  if (organizationName === null && lastName === null) {
    const name = text('name');
    if (name !== null) ({ firstName, lastName } = splitName(name));
  }
  if (organizationName === null && lastName === null) return { reason: 'name_missing' };

  const number = text('number');
  if (number !== null && !NUMBER_PATTERN.test(number)) return { reason: 'number_invalid' };

  const rawVat = text('vatId');
  const vatId = rawVat === null ? null : rawVat.replace(/\s+/gu, '').toUpperCase();
  if (vatId !== null && !VAT_ID_PATTERN.test(vatId)) return { reason: 'vat_id_invalid' };

  const email = text('email');
  if (email !== null && !z.email().safeParse(email).success) return { reason: 'email_invalid' };

  const country = countryOf(text('country'));
  if (country === null) return { reason: 'country_invalid' };

  const street = text('street');
  const zip = text('zip');
  const city = text('city');
  const given = [street, zip, city].filter((part) => part !== null).length;
  if (given !== 0 && given !== 3) return { reason: 'address_incomplete' };

  const phone = text('phone');
  const isOrganization = organizationName !== null;
  const parsed = createContactRequestSchema.safeParse({
    kind: isOrganization ? 'organization' : 'person',
    roles: ['customer'],
    salutation: null,
    title: null,
    firstName: isOrganization ? null : firstName,
    lastName: isOrganization ? null : lastName,
    nameAddition: null,
    organizationName,
    parentOrganizationId: null,
    position: null,
    formOfAddress: 'formal',
    paymentTermDays: null,
    isBusiness: isOrganization,
    vatId,
    notes: text('notes'),
    customFields: {},
    addresses:
      street !== null && zip !== null && city !== null
        ? [
            {
              label: null,
              street,
              addressAddition: null,
              zip,
              city,
              country,
              isBilling: true,
            },
          ]
        : [],
    channels: [
      ...(email === null
        ? []
        : [{ kind: 'email', value: email, label: null, isBillingEmail: true }]),
      ...(phone === null
        ? []
        : [{ kind: 'phone', value: phone, label: null, isBillingEmail: false }]),
    ],
    bankAccounts: [],
    ...(number === null ? {} : { number }),
  });
  return parsed.success ? parsed.data : { reason: 'row_unreadable' };
}

const nameOf = (value: CreateContactRequest): string =>
  value.kind === 'organization'
    ? (value.organizationName ?? '')
    : [value.firstName, value.lastName].filter((part) => part !== null).join(' ');

const nameKey = (name: string, zip: string | null): string =>
  `${normalizedName(name)}|${normalizedName(zip ?? '')}`;

/** Decides every line; writes nothing. `existing` are all contacts of the workspace. */
export function planContacts(
  records: readonly CsvRecord[],
  mapping: ImportMapping,
  existing: readonly ContactKey[],
): Planned<CreateContactRequest>[] {
  const numbers = new Set(existing.flatMap((key) => (key.number === null ? [] : [key.number])));
  const names = new Set(existing.map((key) => nameKey(key.displayName, key.zip)));
  const planned: Planned<CreateContactRequest>[] = [];
  for (const record of records) {
    const built = request(record, mapping);
    let result: LineResult;
    if ('reason' in built) {
      result = invalid(built.reason);
      planned.push({ line: record.line, result });
      continue;
    }
    const number = built.number ?? null;
    const key = nameKey(nameOf(built), built.addresses[0]?.zip ?? null);
    if (number !== null) {
      if (numbers.has(number)) {
        // Taken before the file or earlier in it – the report tells which.
        result = duplicate(
          existing.some((contact) => contact.number === number)
            ? 'number_exists'
            : 'duplicate_in_file',
        );
      } else {
        numbers.add(number);
        names.add(key);
        result = create();
      }
    } else if (names.has(key)) {
      result = duplicate(
        existing.some((contact) => nameKey(contact.displayName, contact.zip) === key)
          ? 'same_name_exists'
          : 'duplicate_in_file',
      );
    } else {
      names.add(key);
      result = create();
    }
    planned.push(
      result.outcome === 'create'
        ? { line: record.line, result, row: built }
        : { line: record.line, result },
    );
  }
  return planned;
}
