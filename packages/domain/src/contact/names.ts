// Names and greetings of a contact (CON-02, CON-03).
import type { ContactKind, FormOfAddress } from '@billjack/contracts';

export interface ContactNameParts {
  readonly kind: ContactKind;
  readonly salutation: 'mr' | 'ms' | null;
  readonly title: string | null;
  readonly firstName: string | null;
  readonly lastName: string | null;
  readonly organizationName: string | null;
  readonly formOfAddress: FormOfAddress;
}

const joinWords = (words: readonly (string | null)[]): string =>
  words.filter((word): word is string => word !== null && word !== '').join(' ');

/** An organization: its name. A person: "Title First Last". */
export function contactDisplayName(
  contact: Pick<ContactNameParts, 'kind' | 'title' | 'firstName' | 'lastName' | 'organizationName'>,
): string {
  if (contact.kind === 'organization') return contact.organizationName ?? '';
  return joinWords([contact.title, contact.firstName, contact.lastName]);
}

/**
 * The whole greeting. `formal` (Sie): "Guten Tag Herr Lenz" / "Guten Tag Frau Petersen";
 * without salutation, or for an organization without a person: "Guten Tag".
 * `informal` (Du): "Hallo Mira" (first name); without first name: "Hallo".
 */
export function contactGreeting(contact: ContactNameParts): string {
  const isPerson = contact.kind === 'person';
  if (contact.formOfAddress === 'informal') {
    return joinWords(['Hallo', isPerson ? contact.firstName : null]);
  }
  if (!isPerson || contact.salutation === null || contact.lastName === null) return 'Guten Tag';
  const form = contact.salutation === 'mr' ? 'Herr' : 'Frau';
  return `Guten Tag ${form} ${contact.lastName}`;
}
