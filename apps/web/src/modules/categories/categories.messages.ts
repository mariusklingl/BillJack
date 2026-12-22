// Texts of the categories module (Du-form, German). Code speaks English, the screen German.
import type { CATEGORY_GROUPS } from '@billjack/contracts';
import { createTranslator, defineMessages } from '../../i18n/index.ts';

export const categoryMessages = defineMessages({
  // shell
  navLabel: 'Bereiche der Einstellungen',
  commandCategories: 'Einstellungen: Kategorien',
  loading: 'Kategorien werden geladen',
  loadFailed: 'Die Kategorien konnten nicht geladen werden.',
  loadFailedText: 'Prüfe deine Verbindung und versuche es erneut.',
  retry: 'Erneut versuchen',
  cancel: 'Abbrechen',
  save: 'Speichern',

  // page (SCR-76)
  pageTitle: 'Kategorien',
  pageLead:
    'Jede Buchung gehört in eine Kategorie. Die Kategorie bestimmt, in welche Zeile der Einnahmenüberschussrechnung sie fließt.',
  readOnlyTitle: 'Du kannst die Kategorien ansehen, aber nicht ändern.',
  readOnlyText: 'Kategorien ändert nur, wer den Arbeitsbereich verwaltet.',
  unverifiedTitle: 'Das Formular {year} ist noch nicht gegen den amtlichen Vordruck geprüft.',
  unverifiedText:
    'Die Zeilen und Kennzahlen stammen aus dem Stand der Recherche. Prüfe sie vor dem Jahresabschluss.',
  create: 'Kategorie anlegen',
  showArchived: 'Archivierte zeigen',
  tableLabel: 'Kategorien: {group}',
  colName: 'Kategorie',
  colDirection: 'Art',
  colEuer: 'EÜR-Zeile',
  systemBadge: 'Start-Kategorie',
  archivedBadge: 'Archiviert',
  edit: 'Bearbeiten',
  archive: 'Archivieren',
  unarchive: 'Wiederherstellen',
  emptyTitle: 'Keine Kategorien',
  emptyText: 'Hier erscheinen die Kategorien, sobald sie angelegt sind.',
  archivedToast: 'Kategorie archiviert',
  unarchivedToast: 'Kategorie wiederhergestellt',
  savedToast: 'Gespeichert',
  createdToast: 'Kategorie angelegt',
  noEuerLine: 'Keine EÜR-Zeile',

  // directions
  directionIncome: 'Einnahme',
  directionExpense: 'Ausgabe',
  directionPrivateWithdrawal: 'Privatentnahme',
  directionPrivateDeposit: 'Privateinlage',
  directionNeutral: 'Neutral',

  // groups
  groupIncome: 'Einnahmen',
  groupServices: 'Fremdleistungen',
  groupIt: 'IT und Kommunikation',
  groupOffice: 'Büro und Räume',
  groupTravel: 'Reisen und Fahrten',
  groupMarketing: 'Marketing und Repräsentation',
  groupAdvice: 'Beratung',
  groupAssets: 'Anschaffungen und Abschreibung',
  groupTaxes: 'Steuern',
  groupOther: 'Weitere Ausgaben',
  groupPrivate: 'Privat',
  groupNeutral: 'Ohne Wirkung auf die EÜR',

  // sheet
  sheetCreateTitle: 'Kategorie anlegen',
  sheetEditTitle: 'Kategorie bearbeiten',
  sheetEditSystemHint:
    'Das ist eine Start-Kategorie. Art und EÜR-Zeile sind festgelegt; Name, Erklärung und Schalter kannst du anpassen.',
  fieldName: 'Name',
  fieldDescription: 'Erklärung',
  fieldDescriptionHint: 'Ein bis zwei Sätze: was gehört hinein, was nicht.',
  fieldGroup: 'Gruppe',
  fieldDirection: 'Art',
  fieldPosition: 'EÜR-Zeile',
  fieldPositionPlaceholder: 'Zeile suchen',
  fieldPositionHint:
    '„Sonstige Betriebsausgaben“ (Zeile 60) ist die letzte Wahl: nimm sie nur, wenn keine genauere Zeile passt.',
  fieldPositionNoneHint: 'Eine neutrale Kategorie hat keine EÜR-Zeile.',
  fieldAllowsDirect: 'Direkt buchen erlauben',
  fieldAllowsDirectText:
    'Bewegungen im Kontoauszug lassen sich ohne Beleg dieser Kategorie zuordnen.',
  fieldRecurring: 'Meist wiederkehrend',
  fieldRecurringText: 'Belege dieser Kategorie gelten standardmäßig als regelmäßig wiederkehrend.',
  fieldPrivateShare: 'Privater Anteil in Prozent',
  fieldPrivateShareHint:
    'Vorschlag für gemischt genutzte Ausgaben, zum Beispiel einen Telefonvertrag.',
  nameRequired: 'Gib einen Namen ein.',
  positionRequired: 'Wähle eine EÜR-Zeile.',
  positionUnknown: 'Diese EÜR-Zeile passt nicht zur Art der Kategorie.',
  positionInUse:
    'Auf diese Kategorie ist schon gebucht. Ihre EÜR-Zeile bleibt deshalb, wie sie ist – sonst würden frühere Buchungen in eine andere Zeile wandern. Lege für die neue Zeile eine eigene Kategorie an.',
  shareInvalid: 'Gib eine Zahl von 0 bis 100 ein.',
  positionOption: 'Zeile {line} · Kz {code}',
  positionOptionNoCode: 'Zeile {line}',

  // picker (SCR-32)
  pickerPlaceholder: 'Kategorie wählen',
  pickerSearchLabel: 'Kategorie suchen',
  pickerSearchPlaceholder: 'Name oder Erklärung',
  pickerListLabel: 'Kategorien',
  pickerPopupLabel: 'Kategorie auswählen',
  pickerFavorites: 'Favoriten',
  pickerLoading: 'Kategorien werden geladen',
  pickerNoHits: 'Keine Kategorie für „{query}“.',
  pickerEmpty: 'Es gibt noch keine Kategorien.',
  pickerKeys: '↑↓ wählen · ↵ übernehmen · ⇧↵ Favorit · Esc schließen',
  favoriteAdd: 'Als Favorit markieren: {name}',
  favoriteRemove: 'Favorit entfernen: {name}',
  euerLine: 'Zeile {line} · Kz {code}',
  euerLineNoCode: 'Zeile {line}',
});

export const categoryText = createTranslator(categoryMessages);

export const GROUP_MESSAGE = {
  income: 'groupIncome',
  services: 'groupServices',
  it: 'groupIt',
  office: 'groupOffice',
  travel: 'groupTravel',
  marketing: 'groupMarketing',
  advice: 'groupAdvice',
  assets: 'groupAssets',
  taxes: 'groupTaxes',
  other: 'groupOther',
  private: 'groupPrivate',
  neutral: 'groupNeutral',
} as const satisfies Record<(typeof CATEGORY_GROUPS)[number], keyof typeof categoryMessages>;

export const DIRECTION_MESSAGE = {
  income: 'directionIncome',
  expense: 'directionExpense',
  private_withdrawal: 'directionPrivateWithdrawal',
  private_deposit: 'directionPrivateDeposit',
  neutral: 'directionNeutral',
} as const satisfies Record<string, keyof typeof categoryMessages>;
