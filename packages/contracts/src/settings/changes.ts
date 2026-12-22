import { z } from 'zod';
import { idSchema, instantSchema, pageOf, pageQuerySchema } from '../common.ts';

// Change log of the settings (SET-11, R-GOBD-10). Append-only (🔒). One entry per changed
// field, with the old and the new value as the text a person would read. Reading needs
// `manage`: the log contains bank details.

export const SETTINGS_AREAS = [
  'company',
  'tax_status',
  'bank_details',
  'numbering',
  'text_template',
  'layout',
  'units',
] as const;
export const settingsAreaSchema = z.enum(SETTINGS_AREAS);
export type SettingsArea = z.infer<typeof settingsAreaSchema>;

export const settingsChangeSchema = z.object({
  id: idSchema,
  area: settingsAreaSchema,
  /** Stable key of the field, e.g. `taxNumber`, `invoice.format`, `mail_invoice:Standard`. */
  field: z.string(),
  oldValue: z.string().nullable(),
  newValue: z.string().nullable(),
  changedByName: z.string().nullable(),
  createdAt: instantSchema,
});
export type SettingsChange = z.infer<typeof settingsChangeSchema>;

/** `GET /settings/changes` – newest first. */
export const settingsChangesQuerySchema = pageQuerySchema.extend({
  area: settingsAreaSchema.optional(),
});
export const settingsChangesResponseSchema = pageOf(settingsChangeSchema);
