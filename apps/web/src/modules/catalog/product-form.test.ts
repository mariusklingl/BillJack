import { describe, expect, it } from 'vitest';
import { productFormSchema, toRequest, type ProductFormValues } from './product-form.ts';

const values = (overrides: Partial<ProductFormValues> = {}): ProductFormValues => ({
  kind: 'service',
  name: ' Website-Pflege ',
  number: '',
  description: '',
  unit: 'Stunden',
  priceCents: 8550,
  internalNote: '',
  ...overrides,
});

describe('product form', () => {
  it('R-GELD-01: hands the price on as integer cents', () => {
    const request = toRequest(values(), 'create');
    expect(request.priceCents).toBe(8550);
    expect(Number.isInteger(request.priceCents)).toBe(true);
  });

  it('trims texts, turns empty ones into null and leaves the number out on create', () => {
    const request = toRequest(values(), 'create');
    expect(request).toMatchObject({
      name: 'Website-Pflege',
      description: null,
      internalNote: null,
    });
    expect(request).not.toHaveProperty('number');
  });

  it('sends the number as it is on update, and null when it is cleared', () => {
    expect(toRequest(values({ number: ' P-3 ' }), 'update').number).toBe('P-3');
    expect(toRequest(values(), 'update').number).toBeNull();
  });

  it('requires a name and a price and refuses odd numbers', () => {
    const paths = (v: ProductFormValues) =>
      productFormSchema.safeParse(v).error?.issues.map((issue) => issue.path.join('.')) ?? [];
    expect(paths(values({ name: '  ', priceCents: null }))).toEqual(['name', 'priceCents']);
    expect(paths(values({ number: 'P 3!' }))).toEqual(['number']);
    expect(paths(values({ priceCents: -1 }))).toContain('priceCents');
    expect(paths(values({ priceCents: 1.5 }))).toContain('priceCents');
    expect(paths(values())).toEqual([]);
  });
});
