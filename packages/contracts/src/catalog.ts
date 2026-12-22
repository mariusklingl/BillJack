import { z } from 'zod';
import {
  centsSchema,
  idSchema,
  instantSchema,
  nullableTextSchema,
  pageOf,
  pageQuerySchema,
  textSchema,
} from './common.ts';

// Products and services (PRD-01 to PRD-04). A line item copies name, description, unit and
// price when the product is picked: changing or archiving a product never alters a document.

export const PRODUCT_KINDS = ['service', 'article'] as const;
export const productKindSchema = z.enum(PRODUCT_KINDS);
export type ProductKind = z.infer<typeof productKindSchema>;

const productFields = {
  kind: productKindSchema,
  name: textSchema(200),
  /** Printed below the name on a document; line breaks are kept. */
  description: nullableTextSchema(4000),
  /** The label of a unit ("Stunden"), stored as text (SET-07). */
  unit: nullableTextSchema(40),
  /** Sales price per unit in cents (R-GELD-01). Never negative: discounts are line items. */
  priceCents: centsSchema.min(0).max(99_999_999_99),
  /** Never printed. */
  internalNote: nullableTextSchema(2000),
};

/**
 * `POST /products` (`write`). `number` left out: the next one of the range `product`;
 * `null`: none; text: taken as it is (`PRODUCT_NUMBER_TAKEN` when it exists).
 */
export const createProductRequestSchema = z.object({
  ...productFields,
  number: nullableTextSchema(40).optional(),
});
export type CreateProductRequest = z.infer<typeof createProductRequestSchema>;

/** `PATCH /products/:id` (`write`) – the whole record. */
export const updateProductRequestSchema = z.object({
  ...productFields,
  number: nullableTextSchema(40),
});
export type UpdateProductRequest = z.infer<typeof updateProductRequestSchema>;

export const productSchema = z.object({
  id: idSchema,
  number: z.string().nullable(),
  kind: productKindSchema,
  name: z.string(),
  description: z.string().nullable(),
  unit: z.string().nullable(),
  priceCents: centsSchema,
  internalNote: z.string().nullable(),
  archivedAt: instantSchema.nullable(),
  createdAt: instantSchema,
  updatedAt: instantSchema,
});
export type Product = z.infer<typeof productSchema>;

export const PRODUCT_SORTS = ['name', '-name', 'number', '-number', 'price', '-price'] as const;

/** `GET /products` – search over name, number and description. */
export const productListQuerySchema = pageQuerySchema.extend({
  q: z.string().trim().max(200).optional(),
  kind: productKindSchema.optional(),
  archived: z.enum(['exclude', 'only', 'include']).default('exclude'),
  sort: z.enum(PRODUCT_SORTS).default('name'),
});
export type ProductListQuery = z.infer<typeof productListQuerySchema>;

export const productListResponseSchema = pageOf(productSchema);

export const PRODUCT_ERROR_CODES = [
  /** A manually set number exists already in this workspace. */
  'PRODUCT_NUMBER_TAKEN',
] as const;
export type ProductErrorCode = (typeof PRODUCT_ERROR_CODES)[number];
