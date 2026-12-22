import { z } from 'zod';
import { dateSchema, idSchema } from '../common.ts';
import { taxRegimeSchema } from '../settings/tax-status.ts';
import { textTemplateKindSchema } from '../settings/templates.ts';
import { defineEvent } from './define.ts';

// Events of the settings module. Payloads carry keys, never the values themselves.

export const CompanyProfileUpdated = defineEvent(
  'settings.company_updated',
  1,
  z.object({ fields: z.array(z.string()) }),
);

export const CompanyBankDetailsChanged = defineEvent(
  'settings.bank_details_changed',
  1,
  z.object({ bankDetailId: idSchema, change: z.enum(['created', 'updated', 'deleted']) }),
);

export const TaxStatusChanged = defineEvent(
  'settings.tax_status_changed',
  1,
  z.object({ periodId: idSchema, validFrom: dateSchema, regime: taxRegimeSchema }),
);

export const TextTemplateChanged = defineEvent(
  'settings.text_template_changed',
  1,
  z.object({
    templateId: idSchema,
    kind: textTemplateKindSchema,
    change: z.enum(['created', 'updated', 'deleted', 'made_default']),
  }),
);

export const LayoutSettingsUpdated = defineEvent(
  'settings.layout_updated',
  1,
  z.object({ fields: z.array(z.string()) }),
);

export const UnitsChanged = defineEvent('settings.units_changed', 1, z.object({}));
