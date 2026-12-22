import { createTranslator, defineMessages } from '../../../i18n/index.ts';

// Texts of StatTile.
export const statText = createTranslator(
  defineMessages({
    loading: 'Kennzahlen werden geladen',
    up: 'gestiegen',
    down: 'gesunken',
    flat: 'unverändert',
  }),
);
