// Texts of PageHeader that the block cannot know from its caller.
import { createTranslator, defineMessages } from '../../../i18n/index.ts';

export const pageHeaderMessages = defineMessages({
  path: 'Pfad',
  saved: 'Gespeichert',
  saving: 'Speichert …',
  error: 'Nicht gespeichert – Verbindung prüfen',
  retry: 'Erneut versuchen',
});

export const pageHeaderText = createTranslator(pageHeaderMessages);
