import { createTranslator, defineMessages } from '../../../i18n/index.ts';

// Texts of AutomationMark (the four stages of a recurring invoice).
export const automationText = createTranslator(
  defineMessages({
    remind: 'Erinnern',
    draft: 'Entwurf',
    lock: 'Festschreiben',
    send: 'Senden',
  }),
);
