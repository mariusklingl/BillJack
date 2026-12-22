import { createTranslator, defineMessages } from '../../../i18n/index.ts';

// Texts of SuggestionCard.
export const suggestionText = createTranslator(
  defineMessages({
    labelMatch: 'Vorschlag',
    labelCategory: 'Kategorie',
    labelContact: 'Kontakt',
    labelText: 'Betreff',
    labelReceipt: 'Belegdaten',
    certain: 'sicher',
    likely: 'wahrscheinlich',
    sourceRule: 'Quelle: Regel',
    sourceAi: 'Quelle: KI',
    reason: 'Begründung:',
    acceptMatch: 'Zuordnen',
    acceptOther: 'Übernehmen',
    reject: 'Ablehnen',
    rejectOther: 'Andere wählen',
    rejectIcon: 'Ablehnen',
    doneMatch: 'Zugeordnet',
    doneOther: 'Übernommen',
    undo: 'Rückgängig',
  }),
);
