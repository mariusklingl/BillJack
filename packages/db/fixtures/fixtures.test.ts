// Guards the rule that fixtures contain invented data only.
import { describe, expect, it } from 'vitest';
import { nordlichtWebstudio } from './index.ts';

const sample = nordlichtWebstudio;

function allEmails(): string[] {
  return [
    sample.company.email,
    ...sample.contacts.flatMap((c) =>
      c.channels.filter((ch) => ch.kind === 'email').map((ch) => ch.value),
    ),
    ...sample.members.map((m) => m.email),
    ...sample.invitations.map((i) => i.email),
  ];
}

describe('sample workspace "Nordlicht Webstudio"', () => {
  it('has the agreed size: 6 contacts, 4 products', () => {
    expect(sample.contacts).toHaveLength(6);
    expect(sample.products).toHaveLength(4);
  });

  it('uses only reserved .example e-mail domains', () => {
    for (const email of allEmails()) expect(email).toMatch(/^[^@\s]+@[a-z0-9.-]+\.example$/);
  });

  it('uses only the reserved DE00 test IBAN prefix', () => {
    expect(sample.company.bank.iban).toMatch(/^DE00/);
  });

  it('has unique customer and product numbers', () => {
    const contactNumbers = sample.contacts.flatMap((c) => (c.number ? [c.number] : []));
    expect(new Set(contactNumbers).size).toBe(contactNumbers.length);
    expect(contactNumbers).toEqual(['1001', '1002', '1003', '1004']);
    const productNumbers = sample.products.map((p) => p.number);
    expect(new Set(productNumbers).size).toBe(productNumbers.length);
  });

  it('stores prices as integer cents', () => {
    for (const product of sample.products) expect(Number.isInteger(product.priceCents)).toBe(true);
  });

  it('marks at most one billing address and one billing e-mail per contact', () => {
    for (const contact of sample.contacts) {
      expect(contact.addresses.filter((a) => a.isBilling).length).toBeLessThanOrEqual(1);
      expect(contact.channels.filter((ch) => ch.isBillingEmail).length).toBeLessThanOrEqual(1);
    }
  });

  it('has an owner who is instance admin, a member and an open read-only invitation', () => {
    expect(sample.members.map((m) => [m.role, m.isInstanceAdmin])).toEqual([
      ['owner', true],
      ['member', false],
    ]);
    expect(sample.invitations).toHaveLength(1);
    // Invitation tokens are 32 random bytes in base64url (kernel/workspaces/invitation-token.ts).
    for (const invitation of sample.invitations) expect(invitation.token).toMatch(/^[\w-]{43}$/);
  });
});
