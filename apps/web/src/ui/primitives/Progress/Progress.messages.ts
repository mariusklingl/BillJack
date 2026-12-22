import { createTranslator, defineMessages } from '../../../i18n/index.ts';

// Texts of Progress.
export const progressText = createTranslator(
  defineMessages({
    of: 'von',
    under: 'unter der Grenze',
    near: 'nahe an der Grenze',
    over: 'über der Grenze',
    value: 'vereinnahmt',
    projection: 'Hochrechnung',
    limit: 'Grenze',
    projected: 'hochgerechnet',
  }),
);
