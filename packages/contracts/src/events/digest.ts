import { z } from 'zod';
import { idSchema } from '../common.ts';
import { digestCadenceSchema, digestFailureSchema, digestPeriodSchema } from '../digest.ts';
import { defineEvent } from './define.ts';

// Events of the brief into one's own mailbox. IDs, the period and flags only –
// never an address, a title of the worklist or a number.

/** A person changed their own setting. */
export const DigestSettingsChanged = defineEvent(
  'digest.settings_changed',
  1,
  z.object({
    userId: idSchema,
    enabled: z.boolean(),
    cadence: digestCadenceSchema,
    withAmounts: z.boolean(),
  }),
);

/** A brief went to the mail server; `points` is how many open items it named. */
export const DigestSent = defineEvent(
  'digest.sent',
  1,
  z.object({
    userId: idSchema,
    period: digestPeriodSchema,
    points: z.number().int().min(0),
  }),
);

/** A brief could not be sent; it appears on the person's worklist. */
export const DigestFailed = defineEvent(
  'digest.failed',
  1,
  z.object({
    userId: idSchema,
    period: digestPeriodSchema,
    failure: digestFailureSchema,
  }),
);
