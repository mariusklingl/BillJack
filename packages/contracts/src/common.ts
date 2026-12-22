import { z } from 'zod';

/** Primary keys are UUIDs (version 7). */
export const idSchema = z.uuid();
export type Id = z.infer<typeof idSchema>;

/** Money is an integer in cents – never a float (docs/conventions.md). */
export const centsSchema = z.number().int().safe();
export type Cents = z.infer<typeof centsSchema>;

/** ISO 4217 code. BillJack books in EUR; other currencies appear on receipts only. */
export const currencySchema = z.string().regex(/^[A-Z]{3}$/);

/** A point in time in UTC, e.g. `2027-06-14T08:15:00.000Z`. */
export const instantSchema = z.iso.datetime();

/** A business date without time, e.g. `2027-06-14`. */
export const dateSchema = z.iso.date();

/** Cursor pagination for every list (docs/architecture.md §9). */
export const pageQuerySchema = z.object({
  cursor: z.string().min(1).max(500).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type PageQuery = z.infer<typeof pageQuerySchema>;

export const pageOf = <Item extends z.ZodType>(item: Item) =>
  z.object({
    items: z.array(item),
    /** Absent on the last page. */
    nextCursor: z.string().optional(),
  });

/** A required text: trimmed, not empty. */
export const textSchema = (max: number) => z.string().trim().min(1).max(max);

/** An optional text: `null` when empty. Clients send `null`, never an empty string. */
export const nullableTextSchema = (max: number) => textSchema(max).nullable();

/** ISO 3166-1 alpha-2, upper case (`DE`). */
export const countryCodeSchema = z.string().regex(/^[A-Z]{2}$/);

/** IBAN without spaces, upper case. */
export function normalizeIban(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase();
}

/** Checks form and check digits (ISO 13616, modulo 97) of a normalized IBAN. */
export function isValidIban(iban: string): boolean {
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const char of rearranged) {
    const digits = char >= 'A' ? String(char.charCodeAt(0) - 55) : char;
    for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

/** An IBAN as typed by a person: normalized, then checked. Stored and returned without spaces. */
export const ibanSchema = z
  .string()
  .max(42)
  .transform(normalizeIban)
  .refine(isValidIban, { message: 'Invalid IBAN' });

export const bicSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/);
