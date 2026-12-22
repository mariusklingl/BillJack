// Address block of a contact (CON-05).

export interface AddressParts {
  readonly street: string;
  readonly addressAddition: string | null;
  readonly zip: string;
  readonly city: string;
  readonly country: string;
  readonly isBilling: boolean;
}

/** The billing address; without one, the first address. */
export function pickBillingAddress<Address extends Pick<AddressParts, 'isBilling'>>(
  addresses: readonly Address[],
): Address | null {
  return addresses.find((address) => address.isBilling) ?? addresses[0] ?? null;
}

/** Street, addition, "zip city" – the country line is added by the document when abroad. */
export function billingAddressLines(addresses: readonly AddressParts[]): string[] {
  const address = pickBillingAddress(addresses);
  if (!address) return [];
  const lines = [address.street];
  if (address.addressAddition) lines.push(address.addressAddition);
  lines.push(`${address.zip} ${address.city}`);
  return lines;
}
