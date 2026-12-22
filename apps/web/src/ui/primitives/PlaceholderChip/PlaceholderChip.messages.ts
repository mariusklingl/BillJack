import { createTranslator, defineMessages } from '../../../i18n/index.ts';

// Texts of PlaceholderChip.
export const placeholderText = createTranslator(
  defineMessages({
    chip: 'Platzhalter {label}',
    chipUnknown: 'Platzhalter {label}, unbekannt',
    unknown: 'unbekannt',
    list: 'Platzhalter',
    search: 'Platzhalter suchen',
    none: 'Kein Platzhalter gefunden.',
  }),
);
