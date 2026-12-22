// Texts of the units page (SET-07). German, Du-form.
import { createTranslator, defineMessages } from '../../i18n/index.ts';

export const unitsMessages = defineMessages({
  title: 'Einheiten',
  lead: 'Einheiten für Positionen in Rechnungen und Produkten. In Dokumenten steht die Bezeichnung als Text – Änderungen hier ändern keine bestehenden Dokumente.',
  listTitle: 'Liste der Einheiten',
  listDescription: 'Die Reihenfolge gilt in allen Auswahllisten.',
  rowLabel: 'Bezeichnung der Einheit {position}',
  moveUp: 'Einheit {name} nach oben',
  moveDown: 'Einheit {name} nach unten',
  remove: 'Einheit {name} entfernen',
  removeShort: 'Entfernen',
  addLabel: 'Neue Einheit',
  addPlaceholder: 'z. B. Wochen',
  add: 'Hinzufügen',
  save: 'Speichern',
  discard: 'Verwerfen',
  saved: 'Einheiten gespeichert',
  emptyTitle: 'Noch keine Einheiten',
  emptyText: 'Füge unten eine Einheit hinzu, damit Positionen eine Einheit bekommen.',
  errorEmpty: 'Gib eine Bezeichnung ein.',
  errorDuplicate: 'Diese Bezeichnung gibt es schon.',
  errorTooLong: 'Höchstens 40 Zeichen.',
  errorTooMany: 'Mehr als 50 Einheiten sind nicht möglich.',
  defaultTitle: 'Standard-Einheit',
  defaultDescription: 'Neue Positionen und Produkte starten mit dieser Einheit.',
  defaultLabel: 'Standard-Einheit',
  defaultNone: 'Keine',
  defaultSaved: 'Standard-Einheit gespeichert',
  defaultNeedsSave: 'Speichere zuerst die Liste, dann kannst du die Standard-Einheit wählen.',
  removedDefaultHint: 'Entfernst du die Standard-Einheit, bleibt keine Standard-Einheit gesetzt.',
});

export const unitsText = createTranslator(unitsMessages);
