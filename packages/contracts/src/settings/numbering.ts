import { z } from 'zod';
import { instantSchema } from '../common.ts';
import { numberSequenceTypeSchema } from '../kernel/numbering.ts';

// Number ranges (SET-04, R-NUM-03/04; screen SCR-71). The kernel owns the table and the
// rules; the settings module offers the screen. Changing needs `manage`.

export const numberSequenceSchema = z.object({
  type: numberSequenceTypeSchema,
  format: z.string(),
  nextValue: z.number().int().min(1),
  /** The next number as it would be issued today. */
  preview: z.string(),
  updatedAt: instantSchema.nullable(),
});
export type NumberSequence = z.infer<typeof numberSequenceSchema>;

/** `GET /settings/number-sequences` – always every type of `NUMBER_SEQUENCE_TYPES`. */
export const numberSequencesResponseSchema = z.object({ items: z.array(numberSequenceSchema) });

/** `PUT /settings/number-sequences/:type` */
export const updateNumberSequenceRequestSchema = z.object({
  format: z.string().trim().min(1).max(60),
  nextValue: z.number().int().min(1).max(999_999_999),
});
