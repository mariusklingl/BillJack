// The recipient of a document as a snapshot (CON-02).
import type { BillingRecipient, ContactChannel } from '@billjack/contracts';
import { billingAddressLines, pickBillingAddress, type AddressParts } from './address.ts';
import { contactDisplayName, contactGreeting, type ContactNameParts } from './names.ts';

export interface RecipientSource extends ContactNameParts {
  readonly id: string;
  readonly number: string | null;
  readonly paymentTermDays: number | null;
  readonly isBusiness: boolean;
  readonly vatId: string | null;
  readonly addresses: readonly AddressParts[];
  readonly channels: readonly Pick<ContactChannel, 'kind' | 'value' | 'isBillingEmail'>[];
}

const billingEmail = (contact: RecipientSource): string | null =>
  contact.channels.find((channel) => channel.kind === 'email' && channel.isBillingEmail)?.value ??
  null;

/**
 * Organization → its name, no contact person. Person of an organization → the organization is
 * the recipient, the person the contact person; address and billing e-mail of the person, else of
 * the organization; payment term of the person, else of the organization. Person alone → the person.
 */
export function buildBillingRecipient(
  contact: RecipientSource,
  parent: RecipientSource | null,
): BillingRecipient {
  const organization = contact.kind === 'person' ? parent : null;
  const addresses =
    contact.addresses.length > 0 || organization === null
      ? contact.addresses
      : organization.addresses;
  const address = pickBillingAddress(addresses);
  return {
    contactId: contact.id,
    number: contact.number ?? organization?.number ?? null,
    name: organization ? contactDisplayName(organization) : contactDisplayName(contact),
    contactPerson: organization ? contactDisplayName(contact) : null,
    addressLines: billingAddressLines(addresses),
    country: address?.country ?? null,
    isBusiness: contact.isBusiness || (organization?.isBusiness ?? false),
    vatId: contact.vatId ?? organization?.vatId ?? null,
    email: billingEmail(contact) ?? (organization ? billingEmail(organization) : null),
    formOfAddress: contact.formOfAddress,
    greeting: contactGreeting(contact),
    paymentTermDays: contact.paymentTermDays ?? organization?.paymentTermDays ?? null,
  };
}
