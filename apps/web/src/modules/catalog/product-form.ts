// The form model of a product: flat values the fields can hold, a schema that checks them with
// the rules of the contract, and the conversion to the API shape. The price is held in cents.
import {
  PRODUCT_KINDS,
  type CreateProductRequest,
  type Product,
  type UpdateProductRequest,
} from '@billjack/contracts';
import { z } from 'zod';
import { catalogText } from './catalog.messages.ts';

const MAX_PRICE_CENTS = 99_999_999_99;

export const productFormSchema = z
  .object({
    kind: z.enum(PRODUCT_KINDS),
    name: z.string().max(200),
    number: z.string().max(40),
    description: z.string().max(4000),
    unit: z.string().max(40),
    priceCents: z.number().int().min(0).max(MAX_PRICE_CENTS).nullable(),
    internalNote: z.string().max(2000),
  })
  .superRefine((value, ctx) => {
    if (value.name.trim() === '') {
      ctx.addIssue({ code: 'custom', path: ['name'], message: catalogText('needName') });
    }
    if (value.number.trim() !== '' && !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value.number.trim())) {
      ctx.addIssue({ code: 'custom', path: ['number'], message: catalogText('badNumber') });
    }
    if (value.priceCents === null) {
      ctx.addIssue({ code: 'custom', path: ['priceCents'], message: catalogText('needPrice') });
    }
  });

export type ProductFormValues = z.infer<typeof productFormSchema>;

export function defaultValues(product?: Product, name = ''): ProductFormValues {
  if (!product) {
    return {
      kind: 'service',
      name,
      number: '',
      description: '',
      unit: '',
      priceCents: null,
      internalNote: '',
    };
  }
  return {
    kind: product.kind,
    name: product.name,
    number: product.number ?? '',
    description: product.description ?? '',
    unit: product.unit ?? '',
    priceCents: product.priceCents,
    internalNote: product.internalNote ?? '',
  };
}

const orNull = (value: string): string | null => {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

/**
 * The request body for the API. A new product with an empty number leaves the field out (the
 * range gives the next one); an edited one sends `null` to clear it.
 */
export function toRequest(
  values: ProductFormValues,
  mode: 'create' | 'update',
): CreateProductRequest | UpdateProductRequest {
  const number = orNull(values.number);
  return {
    kind: values.kind,
    name: values.name.trim(),
    description: orNull(values.description),
    unit: orNull(values.unit),
    // The schema has refused an empty price before this is called.
    priceCents: values.priceCents ?? 0,
    internalNote: orNull(values.internalNote),
    ...(mode === 'create' && number === null ? {} : { number }),
  };
}
