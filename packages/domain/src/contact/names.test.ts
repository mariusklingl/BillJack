import { describe, expect, it } from 'vitest';
import { contactDisplayName, contactGreeting, type ContactNameParts } from './names.ts';

const person = (overrides: Partial<ContactNameParts> = {}): ContactNameParts => ({
  kind: 'person',
  salutation: 'mr',
  title: null,
  firstName: 'Tobias',
  lastName: 'Lenz',
  organizationName: null,
  formOfAddress: 'formal',
  ...overrides,
});

const organization = (overrides: Partial<ContactNameParts> = {}): ContactNameParts => ({
  kind: 'organization',
  salutation: null,
  title: null,
  firstName: null,
  lastName: null,
  organizationName: 'Bäckerei Sonnenkorn',
  formOfAddress: 'formal',
  ...overrides,
});

describe('contactDisplayName', () => {
  it('uses the name of an organization', () => {
    expect(contactDisplayName(organization())).toBe('Bäckerei Sonnenkorn');
  });

  it('writes a person as "First Last", with the title in front', () => {
    expect(contactDisplayName(person())).toBe('Tobias Lenz');
    expect(contactDisplayName(person({ title: 'Dr.' }))).toBe('Dr. Tobias Lenz');
  });

  it('needs only the last name of a person', () => {
    expect(contactDisplayName(person({ firstName: null, salutation: null }))).toBe('Lenz');
  });
});

describe('contactGreeting', () => {
  it('greets formally with Herr or Frau and the last name', () => {
    expect(contactGreeting(person())).toBe('Guten Tag Herr Lenz');
    expect(contactGreeting(person({ salutation: 'ms', lastName: 'Petersen' }))).toBe(
      'Guten Tag Frau Petersen',
    );
  });

  it('greets formally without salutation or for an organization with a plain "Guten Tag"', () => {
    expect(contactGreeting(person({ salutation: null }))).toBe('Guten Tag');
    expect(contactGreeting(organization())).toBe('Guten Tag');
  });

  it('greets informally with the first name', () => {
    expect(contactGreeting(person({ formOfAddress: 'informal', firstName: 'Mira' }))).toBe(
      'Hallo Mira',
    );
  });

  it('greets informally without first name or for an organization with "Hallo"', () => {
    expect(contactGreeting(person({ formOfAddress: 'informal', firstName: null }))).toBe('Hallo');
    expect(contactGreeting(organization({ formOfAddress: 'informal' }))).toBe('Hallo');
  });
});
