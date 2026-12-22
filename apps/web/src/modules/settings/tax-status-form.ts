// The form "Steuerstatus ändern". The kind of income has no preset (R-KU-12): the question is
// asked, and an unanswered one is refused with a message at the field.
import { createTaxStatusPeriodRequestSchema, INCOME_TYPES } from '@billjack/contracts';
import { z } from 'zod';

const shape = createTaxStatusPeriodRequestSchema.shape;

export const taxFormSchema = z.object({
  validFrom: shape.validFrom,
  regime: shape.regime,
  isFoundingYear: z.boolean(),
  incomeType: z.enum(['', ...INCOME_TYPES]),
  reason: z.string().trim().pipe(shape.reason),
});

export type TaxFormInput = z.input<typeof taxFormSchema>;
export type TaxFormValues = z.output<typeof taxFormSchema>;

export const TAX_FIELDS = Object.keys(taxFormSchema.shape) as (keyof TaxFormInput)[];

export const TAX_FORM_DEFAULTS: TaxFormInput = {
  validFrom: '',
  regime: 'small_business',
  isFoundingYear: false,
  incomeType: '',
  reason: '',
};
