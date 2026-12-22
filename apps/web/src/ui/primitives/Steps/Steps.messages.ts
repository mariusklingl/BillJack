import { createTranslator, defineMessages } from '../../../i18n/index.ts';

// Texts of Steps.
export const stepsText = createTranslator(
  defineMessages({
    steps: 'Schritte',
    done: 'erledigt',
    count: 'Schritt {current} von {total}',
  }),
);
