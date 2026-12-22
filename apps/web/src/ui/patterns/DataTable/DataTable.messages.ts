// Texts of DataTable that the block cannot know from its caller.
import { createTranslator, defineMessages } from '../../../i18n/index.ts';

export const dataTableMessages = defineMessages({
  selectAll: 'Alle auswählen',
  selectRow: '{name} auswählen',
  selectionColumn: 'Auswahl',
  actionsColumn: 'Aktionen',
  retry: 'Erneut versuchen',
  loadingWhat: '{what} werden geladen',
  previousPage: 'Vorige Seite',
  nextPage: 'Nächste Seite',
  pages: 'Seiten',
  pageN: 'Seite {page}',
  range: '{from}–{to} von {total} {what}',
  selected: '{count} ausgewählt',
  loadMore: 'Mehr laden',
  expand: '{name} aufklappen',
  hiddenDone: {
    one: '{count} erledigter ausgeblendet ·',
    other: '{count} erledigte ausgeblendet ·',
  },
  show: 'anzeigen',
  stackNote: 'Liste',
});

export const dataTableText = createTranslator(dataTableMessages);
