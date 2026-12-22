import { createTranslator, defineMessages } from '../../../i18n/index.ts';

// Texts of Amount.
export const amountText = createTranslator(
  defineMessages({
    of: 'von',
    voided: 'storniert:',
    converted: 'umgerechnet',
  }),
);
