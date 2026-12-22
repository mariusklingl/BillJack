import { z } from 'zod';
import { idSchema, textSchema } from '../common.ts';

// Units for line items and products (SET-07). Positions store the label as text, so removing
// a unit never changes an existing product or document.

export const unitSchema = z.object({ id: idSchema, label: z.string() });
export type Unit = z.infer<typeof unitSchema>;

/** `GET /settings/units` – in the order of the list. */
export const unitsResponseSchema = z.object({ items: z.array(unitSchema) });

/**
 * `PUT /settings/units` (`manage`) – the whole list in its new order. An entry with `id`
 * keeps its record, one without is new, a missing one is removed. Labels are unique.
 */
export const replaceUnitsRequestSchema = z.object({
  items: z
    .array(z.object({ id: idSchema.optional(), label: textSchema(40) }))
    .max(50)
    .refine(
      (items) => new Set(items.map((item) => item.label.toLowerCase())).size === items.length,
      {
        message: 'Unit labels must be unique',
      },
    ),
});

/** What a workspace starts with. */
export const DEFAULT_UNITS = ['Stück', 'Stunden', 'Tage', 'Monat', 'pauschal', 'km'] as const;
