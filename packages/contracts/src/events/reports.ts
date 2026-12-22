import { z } from 'zod';
import { centsSchema, idSchema } from '../common.ts';
import { defineEvent } from './define.ts';

// Events of the reports module. Only IDs, years and amounts in cents.

/** A year was closed: snapshot stored, year locked (R-EUR-07). */
export const YearClosed = defineEvent(
  'report.year_closed',
  1,
  z.object({
    snapshotId: idSchema,
    taxYear: z.number().int(),
    incomeCents: centsSchema,
    expenseCents: centsSchema,
    profitCents: centsSchema,
  }),
);
