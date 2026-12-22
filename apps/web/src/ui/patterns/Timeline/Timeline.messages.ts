import { createTranslator, defineMessages } from '../../../i18n/index.ts';

// Texts of Timeline.
export const timelineText = createTranslator(
  defineMessages({
    label: 'Verlauf',
    you: 'Du',
    system: 'System',
    rule: 'Regel „{label}“',
    more: {
      one: '{count} älteres Ereignis · anzeigen',
      other: '{count} ältere Ereignisse · anzeigen',
    },
    today: 'heute',
  }),
);
