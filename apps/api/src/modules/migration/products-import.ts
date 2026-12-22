// Products from a CSV file (MIG-02). A line is a duplicate when its article number exists (or
// appeared earlier in the file) or – without a number – when a product of the same name exists.
import type { CreateProductRequest, ImportMapping } from '@billjack/contracts';
import type { CsvRecord } from '@billjack/domain';
import type { ProductKey } from '../catalog/public.ts';
import { amountOf, cellOf, normalizedName } from './csv-table.ts';
import { create, duplicate, invalid, type LineResult, type Planned } from './rows.ts';

const MAX_PRICE_CENTS = 99_999_999_99;
const ARTICLE_WORDS = new Set(['artikel', 'article', 'ware', 'waren', 'produkt', 'product']);

export function planProducts(
  records: readonly CsvRecord[],
  mapping: ImportMapping,
  existing: readonly ProductKey[],
): Planned<CreateProductRequest>[] {
  const numbers = new Set(existing.flatMap((key) => (key.number === null ? [] : [key.number])));
  const names = new Set(existing.map((key) => normalizedName(key.name)));
  const planned: Planned<CreateProductRequest>[] = [];
  for (const record of records) {
    const name = cellOf(record, mapping, 'name');
    const priceText = cellOf(record, mapping, 'price');
    const number = cellOf(record, mapping, 'number');
    let result: LineResult;
    if (name === null || name.length > 200) {
      planned.push({ line: record.line, result: invalid('name_missing') });
      continue;
    }
    const price = priceText === null ? null : amountOf(priceText, mapping);
    if (price === null || price < 0 || price > MAX_PRICE_CENTS) {
      planned.push({ line: record.line, result: invalid('price_invalid') });
      continue;
    }
    if (number !== null && number.length > 40) {
      planned.push({ line: record.line, result: invalid('number_invalid') });
      continue;
    }
    const kind = ARTICLE_WORDS.has((cellOf(record, mapping, 'kind') ?? '').toLowerCase())
      ? 'article'
      : 'service';
    const nameKey = normalizedName(name);
    if (number !== null) {
      if (numbers.has(number)) {
        result = duplicate(
          existing.some((product) => product.number === number)
            ? 'number_exists'
            : 'duplicate_in_file',
        );
      } else {
        numbers.add(number);
        names.add(nameKey);
        result = create();
      }
    } else if (names.has(nameKey)) {
      result = duplicate(
        existing.some((product) => normalizedName(product.name) === nameKey)
          ? 'same_name_exists'
          : 'duplicate_in_file',
      );
    } else {
      names.add(nameKey);
      result = create();
    }
    planned.push(
      result.outcome === 'create'
        ? {
            line: record.line,
            result,
            row: {
              kind,
              name,
              description: cellOf(record, mapping, 'description'),
              unit: cellOf(record, mapping, 'unit'),
              priceCents: price,
              internalNote: null,
              ...(number === null ? {} : { number }),
            },
          }
        : { line: record.line, result },
    );
  }
  return planned;
}
