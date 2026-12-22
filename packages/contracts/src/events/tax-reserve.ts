import { z } from 'zod';
import { centsSchema, dateSchema, idSchema } from '../common.ts';
import { defineEvent } from './define.ts';

// Events of the tax-reserve module. Only IDs, years, the rate and amounts in
// cents – the reserve itself is no booking and emits nothing.

/** A new row of the settings was appended: switched on or off, or another rate. */
export const SettingsChanged = defineEvent(
  'tax_reserve.settings_changed',
  1,
  z.object({
    settingId: idSchema,
    enabled: z.boolean(),
    rateBp: z.number().int().min(0).max(10_000).nullable(),
    validFrom: dateSchema,
  }),
);

/** A prepayment notice was entered; it replaces earlier ones of the same year. */
export const NoticeRecorded = defineEvent(
  'tax_reserve.notice_recorded',
  1,
  z.object({
    noticeId: idSchema,
    taxYear: z.number().int(),
    q1Cents: centsSchema,
    q2Cents: centsSchema,
    q3Cents: centsSchema,
    q4Cents: centsSchema,
    totalCents: centsSchema,
  }),
);
