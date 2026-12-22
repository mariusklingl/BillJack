// Texts of LineItemTable that the block cannot know from its caller.
import { createTranslator, defineMessages } from '../../../i18n/index.ts';

export const lineItemMessages = defineMessages({
  label: 'Positionen',
  service: 'Leistung',
  category: 'Kategorie',
  description: 'Beschreibung',
  quantity: 'Menge',
  unit: 'Einheit',
  price: 'Preis',
  amount: 'Betrag',
  actions: 'Aktionen',
  fieldOf: 'Position {n} {field}',
  handle: 'Position {n} verschieben',
  handleHelp:
    'Pfeil nach oben oder unten verschiebt die Position. Alt plus Pfeil geht in jeder Zeile.',
  sortable: 'sortierbar',
  moved: 'Position {n} von {total} verschoben',
  menu: 'Position {n}: Aktionen',
  duplicate: 'Duplizieren',
  moveUp: 'Nach oben',
  moveDown: 'Nach unten',
  remove: 'Entfernen',
  empty: 'Noch keine Position.',
});

export const lineItemText = createTranslator(lineItemMessages);
