// R-PAY-01: the payload of a GiroCode – the EPC QR code of the European Payments Council
// (EPC069-12 "Quick Response Code: Guidelines to Enable Data Capture for the Initiation of a SEPA
// Credit Transfer", version 002). A banking app reads it and fills in a transfer.
//
// The payload is 12 lines of text, separated by "\n", the last line that carries data ends it:
//
//    1  BCD                 service tag
//    2  002                 version (the BIC may be empty within the EEA)
//    3  1                   character set: UTF-8
//    4  SCT                 SEPA credit transfer
//    5  BIC                 8 or 11 characters, or empty
//    6  name                of the beneficiary, at most 70 characters
//    7  IBAN                of the beneficiary, without spaces
//    8  EUR12.34            amount: EUR 0.01 … 999999999.99, a point, two decimals
//    9  (empty)             purpose code – not used
//   10  (empty)             structured reference (RF …) – not used
//   11  RE-1001             unstructured remittance information, at most 140 characters
//   12  (empty, left out)   note to the payer
//
// Pure: no I/O, no clock. Whatever cannot be encoded gives no payload at all (`null`) rather than
// a half-right one – a GiroCode is a convenience, never a requirement of the document.
import { isValidIban, normalizeIban } from '@billjack/contracts';

/** The largest payload the standard allows (bytes, UTF-8): it fits a QR code of version 13, level M. */
export const EPC_MAX_PAYLOAD_BYTES = 331;
export const EPC_MAX_NAME_LENGTH = 70;
export const EPC_MAX_REMITTANCE_LENGTH = 140;
/** 999 999 999,99 € – the largest amount the standard allows. */
export const EPC_MAX_AMOUNT_CENTS = 99_999_999_999;

export interface EpcPayloadInput {
  /** The beneficiary: the holder of the account. */
  readonly name: string;
  /** With or without spaces; checked by its check digits. */
  readonly iban: string;
  /** Optional in version 002; an unreadable BIC is left out. */
  readonly bic: string | null;
  /** The amount to pay, in cents (integer). */
  readonly amountCents: number;
  /** Unstructured remittance information: the invoice number. */
  readonly remittance: string;
}

// Control characters and line or paragraph separators would break the lines of the payload.
const BREAKING = /[\p{Cc}\u2028\u2029]/gu;
// Invisible format characters (zero width, direction overrides) are never meant to be printed.
const INVISIBLE = /\p{Cf}/gu;
const BIC = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/;

/** One line of text: breaks become spaces, runs of spaces one space, at most `max` characters. */
function line(value: string, max: number): string {
  const cleaned = value.replace(INVISIBLE, '').replace(BREAKING, ' ').replace(/\s+/gu, ' ').trim();
  // Counted in code points, so a character outside the BMP is never cut in half.
  return Array.from(cleaned).slice(0, max).join('').trimEnd();
}

/** 12345 → "EUR123.45": from the integer of cents, no floating point on the way. */
export function epcAmount(amountCents: number): string | null {
  if (!Number.isSafeInteger(amountCents)) return null;
  if (amountCents < 1 || amountCents > EPC_MAX_AMOUNT_CENTS) return null;
  const euros = Math.trunc(amountCents / 100);
  const cents = amountCents % 100;
  return `EUR${String(euros)}.${String(cents).padStart(2, '0')}`;
}

/**
 * R-PAY-01: the payload of a GiroCode, or `null` when none can be built – no name, an IBAN with
 * wrong check digits, an amount outside 0,01 … 999 999 999,99 €, or more than 331 bytes.
 */
export function buildEpcPayload(input: EpcPayloadInput): string | null {
  const iban = normalizeIban(input.iban);
  if (!isValidIban(iban)) return null;
  const amount = epcAmount(input.amountCents);
  if (amount === null) return null;
  const name = line(input.name, EPC_MAX_NAME_LENGTH);
  if (name === '') return null;
  const bic = input.bic === null ? '' : input.bic.replace(/\s+/gu, '').toUpperCase();
  const remittance = line(input.remittance, EPC_MAX_REMITTANCE_LENGTH);

  const lines = [
    'BCD',
    '002',
    '1',
    'SCT',
    BIC.test(bic) ? bic : '',
    name,
    iban,
    amount,
    '',
    '',
    remittance,
  ];
  // The last line that carries data ends the payload: no empty lines at the end.
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  const payload = lines.join('\n');
  return new TextEncoder().encode(payload).length <= EPC_MAX_PAYLOAD_BYTES ? payload : null;
}
