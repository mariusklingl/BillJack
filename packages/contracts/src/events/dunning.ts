import { z } from 'zod';
import { centsSchema, idSchema } from '../common.ts';
import { defineEvent } from './define.ts';

// Events of dunning. No event carries names, numbers or texts.

/** A letter was created and its PDF stored; nothing was sent. */
export const DunningNoticeCreated = defineEvent(
  'dunning.notice_created',
  1,
  z.object({
    noticeId: idSchema,
    invoiceId: idSchema,
    level: z.number().int(),
    openCents: centsSchema,
    feeCents: centsSchema,
    interestCents: centsSchema,
    totalCents: centsSchema,
    pdfFileId: idSchema,
  }),
);

/** The levels of the workspace were saved. */
export const DunningLevelsChanged = defineEvent(
  'dunning.levels_changed',
  1,
  z.object({ levelCount: z.number().int() }),
);
