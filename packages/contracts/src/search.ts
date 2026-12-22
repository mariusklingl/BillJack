import { z } from 'zod';
import { centsSchema, dateSchema, idSchema } from './common.ts';

// Global search (PLT-04): one index over contacts, products, invoices,
// corrections, receipts and bank movements. The index holds only what the list of the owning
// module shows – a title, a subtitle, a date, an amount, a status – never notes, bank details
// of contacts or full texts of documents.

export const SEARCH_ENTITY_TYPES = [
  'contact',
  'product',
  'invoice',
  'correction',
  'receipt',
  'transaction',
] as const;
export const searchEntityTypeSchema = z.enum(SEARCH_ENTITY_TYPES);
export type SearchEntityType = z.infer<typeof searchEntityTypeSchema>;

/**
 * A query is text: at least two and at most 100 characters (the palette sends nothing shorter),
 * without control characters (the database refuses a NUL byte in text).
 */
export const SEARCH_QUERY_MIN = 2;
export const SEARCH_QUERY_MAX = 100;
/** At most this many hits per kind. */
export const SEARCH_MAX_HITS_PER_TYPE = 20;

/** `GET /search?q=` */
export const searchQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(SEARCH_QUERY_MIN)
    .max(SEARCH_QUERY_MAX)
    .regex(/^[^\p{Cc}]+$/u),
});
export type SearchQuery = z.infer<typeof searchQuerySchema>;

export const searchHitSchema = z.object({
  entityType: searchEntityTypeSchema,
  entityId: idSchema,
  /** Name, number or counterparty – what the row is called. */
  title: z.string(),
  /** Number · recipient · reference … as the list shows it. */
  subtitle: z.string().nullable(),
  /** Invoice, receipt or booking date. */
  date: dateSchema.nullable(),
  /** Gross amount of a document; signed for a movement (negative = money out). */
  amountCents: centsSchema.nullable(),
  /** Status value of the owning module (`open`, `paid`, `allocated` …) for the badge. */
  status: z.string().nullable(),
});
export type SearchHit = z.infer<typeof searchHitSchema>;

/** Hits ordered by kind (the order of `SEARCH_ENTITY_TYPES`), best first inside a kind. */
export const searchResponseSchema = z.object({ items: z.array(searchHitSchema) });
export type SearchResponse = z.infer<typeof searchResponseSchema>;

/** `POST /search/rebuild` – the index is built again from the modules. */
export const searchRebuildResponseSchema = z.object({
  documents: z.number().int().min(0),
});
export type SearchRebuildResponse = z.infer<typeof searchRebuildResponseSchema>;
