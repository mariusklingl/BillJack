// Invented bank data for the end-to-end journeys and the demo data: IBANs with a valid check
// digit in a bank code range that does not exist (99012345, "Clearinggebiet 9" is not assigned).

function checkDigits(bban: string): string {
  // ISO 13616: move "DE00" to the end, letters become numbers (D = 13, E = 14), mod 97.
  const digits = `${bban}131400`;
  let remainder = 0;
  for (const char of digits) remainder = (remainder * 10 + Number(char)) % 97;
  return String(98 - remainder).padStart(2, '0');
}

/** A German IBAN of the invented bank 99012345 with the given account number (1…9 999 999 999). */
export function inventedIban(accountNumber: number): string {
  const bban = `99012345${String(accountNumber).padStart(10, '0')}`;
  return `DE${checkDigits(bban)}${bban}`;
}

/** An IBAN as people write it: groups of four. */
export function spaced(iban: string): string {
  return iban.replace(/(.{4})/g, '$1 ').trim();
}
