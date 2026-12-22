import { z } from 'zod';

/** The number ranges of a workspace (R-NUM-01…05). */
export const NUMBER_SEQUENCE_TYPES = [
  'invoice',
  'correction',
  'contact',
  'product',
  'offer',
] as const;
export const numberSequenceTypeSchema = z.enum(NUMBER_SEQUENCE_TYPES);
export type NumberSequenceType = z.infer<typeof numberSequenceTypeSchema>;

/**
 * What a range starts with until the workspace changes it (R-NUM-03): the kernel uses these
 * values the first time a number is taken, and the settings show them before that.
 */
export const DEFAULT_NUMBER_SEQUENCES = {
  invoice: { format: 'RE-%NUMBER', nextValue: 1001 },
  correction: { format: 'RK-%NUMBER', nextValue: 1001 },
  contact: { format: 'K-%NUMBER', nextValue: 1001 },
  product: { format: 'P-%NUMBER', nextValue: 1001 },
  offer: { format: 'AN-%NUMBER', nextValue: 1001 },
} as const satisfies Record<NumberSequenceType, { format: string; nextValue: number }>;
