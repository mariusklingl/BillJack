// Texts of dunning (Du-form, German). Code speaks English, the screen German. No legal promises and
// no rates: a fee or interest is only what the person enters (R-MAHN-01).
import { createTranslator, defineMessages } from '../../i18n/index.ts';

export const dunningMessages = defineMessages({
  // worklist
  pageTitle: 'Mahnwesen',
  pageLead:
    'Überfällige Rechnungen mit der Stufe, die jetzt dran wäre. Nichts geht von allein raus: Du erstellst das Schreiben, siehst dir die Mail an und sendest sie.',
  toPageCommand: 'Zum Mahnwesen',
  scopeLabel: 'Anzeige',
  scopeDue: 'Fällig',
  scopeAll: 'Alle',
  tableLabel: 'Überfällige Rechnungen',
  tablePlural: 'Rechnungen',
  colNumber: 'Rechnung',
  colCustomer: 'Kunde',
  colDue: 'Fällig seit',
  colOverdue: 'Überfällig',
  colLast: 'Zuletzt',
  colSuggested: 'Vorschlag',
  colOpen: 'Offen',
  overdueDays: { one: '{count} Tag', other: '{count} Tage' },
  noLetterYet: 'Noch nichts',
  nothingDue: '–',
  deadlineRuns: 'Frist läuft bis {date}',
  createFor: 'Schreiben erstellen',
  emptyTitle: 'Nichts zu mahnen',
  emptyText: 'Keine überfällige Rechnung braucht gerade ein Schreiben.',
  errorTitle: 'Die Liste konnte nicht geladen werden',
  errorText: 'Versuch es gleich noch einmal.',
  retry: 'Erneut laden',
  settingsLink: 'Mahnstufen einstellen',

  // create dialog
  createTitle: 'Schreiben erstellen',
  createDescription:
    'Das Schreiben wird mit PDF gespeichert und danach nicht mehr geändert. Gesendet wird erst im nächsten Schritt.',
  fieldLevel: 'Stufe',
  fieldDeadline: 'Zahlbar bis',
  fieldFee: 'Gebühr',
  fieldInterest: 'Zinsen',
  feeHint: 'Nur was du hier einträgst, steht im Schreiben. BillJack rechnet nichts aus.',
  feeFlat: 'Pauschale {amount} einsetzen',
  feeFlatHint: 'Unternehmen schulden bei Verzug eine Pauschale von {amount} (§ 288 Abs. 5 BGB).',
  feeConsumerNote:
    'Privatkunde: Die Verzugspauschale von {amount} (§ 288 Abs. 5 BGB) gilt nur gegenüber Unternehmen, deshalb bietet BillJack sie hier nicht an.',
  fieldLetter: 'Text des Schreibens',
  letterHint: 'Platzhalter wie {{dunning.total}} werden beim Erstellen ersetzt.',
  levelMeta: { one: 'ab {count} Tag', other: 'ab {count} Tagen' },
  totalLine: 'Zu zahlen: {amount}',
  createConfirm: 'Erstellen',
  created: 'Schreiben erstellt',
  createdExisting: 'Dieses Schreiben gab es heute schon',
  createFailed: 'Das Schreiben konnte nicht erstellt werden',
  notDunnable: 'Diese Rechnung kann nicht gemahnt werden.',
  placeholderUnknown: 'Unbekannte Platzhalter: {names}',
  deadlineInvalid: 'Das Zahlungsziel darf nicht vor heute liegen.',
  levelUnknown: 'Diese Stufe ist nicht eingestellt.',
  companyIncomplete: 'Deine Firmendaten sind noch unvollständig.',

  // invoice card
  cardTitle: 'Mahnwesen',
  cardEmpty: 'Noch kein Schreiben zu dieser Rechnung.',
  cardListLabel: 'Schreiben zur Rechnung',
  sentOn: 'gesendet am {date}',
  notSent: 'noch nicht gesendet',
  send: 'Senden',
  openPdf: 'PDF',
  createButton: 'Mahnen',
  nextLevel: 'Als Nächstes: {name}',

  // settings
  settingsTitle: 'Mahnstufen',
  settingsLead:
    'Stufen, Tage nach Fälligkeit und Texte für Erinnerung und Mahnungen. Gebühren sind optional und nur, was du einträgst.',
  defaultsBanner: 'Noch nicht gespeichert: Du siehst die Vorschläge von BillJack.',
  readOnlyBanner: 'Nur Inhaberinnen und Admins können die Mahnstufen ändern.',
  levelTitle: 'Stufe {level}',
  fieldName: 'Bezeichnung',
  fieldDays: 'Tage nach Fälligkeit',
  fieldDefaultFee: 'Gebühr (Vorschlag)',
  defaultFeeHint: 'Leer lassen für keine Gebühr.',
  fieldSubject: 'Betreff der Mail',
  fieldMailBody: 'Text der Mail',
  addLevel: 'Stufe hinzufügen',
  removeLevel: 'Stufe entfernen',
  save: 'Speichern',
  saved: 'Mahnstufen gespeichert',
  saveFailed: 'Die Mahnstufen konnten nicht gespeichert werden. Prüf Tage und Platzhalter.',
  daysOrder: 'Die Tage müssen von Stufe zu Stufe steigen.',
});

export type DunningMessageKey = keyof typeof dunningMessages;
export const dunningText = createTranslator(dunningMessages);
