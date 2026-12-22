import { createTranslator, defineMessages } from '../../../i18n/index.ts';

// Deviation: a disabled entry is `text-hint` (not `text-disabled`) – axe cannot see the state on a list item and demands 4.5:1.
// Texts of KeyboardBar.
export const keyboardBarText = createTranslator(
  defineMessages({ label: 'Tastaturkürzel', all: 'Alle Kürzel' }),
);
