// Texts of the banking module (Du-form, German). Code speaks English, the screen German.
import type {
  ImportRowProblem,
  TransactionIgnoreReason,
  TransactionState,
  TransactionType,
} from '@billjack/contracts';
import { createTranslator, defineMessages } from '../../i18n/index.ts';

export const bankMessages = defineMessages({
  // list (SCR-40)
  listTitle: 'Bank',
  toBankCommand: 'Zur Bank',
  balance: 'Kontostand',
  lastImport: 'Stand: letzter Import am {date}',
  noImportYet: 'Stand: noch kein Import',
  manualOnly: 'manuell geführt · ohne Import',
  openCount: '{count} offen',
  recordTransaction: 'Bewegung erfassen',
  importCsv: 'Kontoauszug importieren',
  accountsLabel: 'Konten',
  accountAll: 'Alle',
  statusLabel: 'Status',
  tabAll: 'Alle',
  tabOpen: 'Offen',
  tabAllocated: 'Zugeordnet',
  tabIgnored: 'Ignoriert',
  searchLabel: 'Bewegungen durchsuchen',
  searchPlaceholder: 'Name oder Verwendungszweck',
  periodLabel: 'Zeitraum der Buchungstage',
  tableLabel: 'Bewegungen',
  tablePlural: 'Bewegungen',
  colStatus: 'Status',
  colDate: 'Buchungstag',
  colName: 'Name',
  colType: 'Art',
  colAmount: 'Betrag',
  colOpen: 'Offen',
  originalSub: 'Karte · {amount}',
  sumLabel: '{count} Bewegungen · {open} offen',
  sumCount: { one: '{count} Bewegung', other: '{count} Bewegungen' },
  sumOpen: '{count} offen',
  loadError: 'Die Bewegungen konnten nicht geladen werden',
  loadErrorText: 'Prüfe deine Verbindung und versuche es erneut.',
  retry: 'Erneut versuchen',
  emptyNoBankTitle: 'Noch kein Bankkonto',
  emptyNoBankText:
    'Lege dein Geschäftskonto an. Danach importierst du die Umsätze als Datei deiner Bank (CSV oder CAMT.053); doppelte Zeilen erkennt BillJack selbst.',
  createBankAccount: 'Bankkonto anlegen',
  recordByHand: 'Bewegung von Hand erfassen',
  emptyAccountTitle: 'Noch keine Bewegungen im {account}',
  emptyAllTitle: 'Noch keine Bewegungen',
  emptyAccountText:
    'Exportiere die Umsätze bei deiner Bank (CSV oder CAMT.053) und lade die Datei hier hoch. Doppelte Zeilen erkennt BillJack beim nächsten Import selbst.',
  emptyCashText: 'Erfasse die erste Bewegung von Hand. Die Barkasse geht nie unter 0 €.',
  noHitsTitle: 'Keine Bewegungen gefunden',
  noHitsText: 'Zu diesen Filtern gibt es nichts. Ändere die Suche oder den Zeitraum.',
  resetFilters: 'Filter zurücksetzen',
  differenceTitle: 'Prüfen: Saldo laut Bank weicht ab',
  differenceText:
    '{account}: BillJack rechnet {balance} – die Bank meldete {bank} am {date}. Differenz {difference}. Fehlt eine Bewegung? Importiere den Kontoauszug noch einmal; doppelte Zeilen erkennt BillJack.',
  editAccount: 'Konto bearbeiten',
  createAccount: 'Konto anlegen',
  historyLink: 'Import-Historie',

  // states and types
  stateOpen: 'Offen',
  statePartial: 'Teilweise',
  stateAllocated: 'Zugeordnet',
  stateIgnored: 'Ignoriert',
  typeTransfer: 'Überweisung',
  typeDirectDebit: 'Lastschrift',
  typeCard: 'Karte',
  typeCardRefund: 'Kartenerstattung',
  typeReward: 'Gutschrift',
  typeFee: 'Entgelt',
  typeCash: 'bar',
  typeOther: 'Sonstiges',

  // transaction sheet
  sheetMeta: 'Bewegung vom {date} · {account}',
  sheetNoName: 'Bewegung',
  sectionFacts: 'Angaben',
  sectionRaw: 'Zeile aus der Datei',
  sectionRawHint: 'So hat die Bank die Zeile geliefert – unverändert.',
  sectionNote: 'Notiz',
  sectionAllocations: 'Zuordnungen',
  factAmount: 'Betrag',
  factBooking: 'Buchungstag',
  factValue: 'Wertstellung',
  factType: 'Art',
  factCounterparty: 'Gegenpartei',
  factIban: 'IBAN',
  factReference: 'Verwendungszweck',
  factOriginal: 'Fremdwährung',
  factRate: 'Kurs {rate}',
  factOpen: 'Offen',
  factSource: 'Quelle',
  sourceManual: 'von Hand erfasst',
  sourceImport: 'Import {file} vom {date}',
  noteLabel: 'Notiz',
  notePlaceholder: 'Nur für dich – ändert die Bewegung nicht',
  noteSave: 'Notiz speichern',
  noteSaved: 'Notiz gespeichert',
  ignore: 'Ignorieren',
  unignore: 'Wieder aufnehmen',
  ignored: 'Bewegung ignoriert',
  unignored: 'Bewegung wieder aufgenommen',
  ignoreBlocked: 'Löse zuerst die Zuordnung, dann kannst du die Bewegung ignorieren.',
  ignoreHint:
    'Für Übertragungen zwischen eigenen Konten, doppelte Buchungen der Bank oder Privates: sie bleiben ohne Zuordnung.',
  ignoreTitle: 'Bewegung ignorieren?',
  ignoreText: 'Die Bewegung bleibt ohne Zuordnung. Du kannst sie jederzeit wieder aufnehmen.',
  ignoreIncomeText:
    'Ein ignorierter Geldeingang zählt nicht zur EÜR. Er bleibt dort als Hinweis sichtbar, bis du ihn zuordnest. Du kannst ihn jederzeit wieder aufnehmen.',
  ignoreReason: 'Warum?',
  ignoreReasonMissing: 'Wähle einen Grund.',
  ignoreNote: 'Was ist es?',
  ignoreNoteMissing: 'Schreib kurz, was es ist.',
  ignoreReasonOwnTransfer: 'Übertrag zwischen eigenen Konten',
  ignoreReasonBankDuplicate: 'Doppelte Buchung der Bank',
  ignoreReasonPrivate: 'Privat – nicht geschäftlich',
  ignoreReasonOther: 'Sonstiges',
  ignoreReasonLegacy: 'Sonstiges (vor der Umstellung ignoriert)',
  factIgnoreReason: 'Ignoriert, weil',
  close: 'Schließen',
  detailLoadError: 'Die Bewegung konnte nicht geladen werden',
  actionFailed: 'Das hat nicht geklappt. Versuche es erneut.',

  // record sheet (SCR-44)
  recordTitle: 'Bewegung erfassen',
  recordMeta: 'Für Konten ohne Import, etwa die Barkasse. Den Beleg ordnest du danach zu.',
  recordAccount: 'Konto',
  recordDate: 'Datum',
  recordDirection: 'Richtung',
  directionIn: 'Eingang',
  directionOut: 'Ausgang',
  recordAmount: 'Betrag',
  recordNewBalance: 'Neuer Stand: {balance}',
  recordCounterparty: 'Gegenpartei',
  recordReference: 'Zweck',
  recordLateReason: 'Grund für die Nacherfassung',
  recordLateReasonHint:
    'Eine Barkasse wird Tag für Tag geführt. Liegt der Tag mehr als {days} Tage zurück, hältst du fest, warum du erst jetzt erfasst. Der Grund bleibt an der Bewegung stehen.',
  needLateReason: 'Bitte gib an, warum du die Bewegung erst jetzt erfasst.',
  factLateReason: 'Nacherfasst',
  recordFinal:
    'Nach dem Speichern bleibt die Bewegung unverändert; Fehler korrigierst du mit einer Gegenbuchung.',
  recordSave: 'Speichern',
  recorded: 'Bewegung erfasst',
  cashNegative: 'Die Barkasse würde unter 0 € fallen. Erfasse zuerst eine Einlage.',
  accountArchived: 'Dieses Konto ist archiviert.',
  cancel: 'Abbrechen',

  // account sheet (SCR-45)
  accountCreateTitle: 'Zahlungskonto anlegen',
  accountCreateMeta: 'Bankkonto oder Barkasse',
  accountEditTitle: '{name} bearbeiten',
  accountEditMeta: 'Kontostand in BillJack {balance}',
  accountKind: 'Konto',
  kindBank: 'Bankkonto',
  kindCash: 'Barkasse',
  kindBankHint: 'Umsätze per Datei-Import',
  kindCashHint: 'Bewegungen von Hand, Bestand nie negativ',
  accountName: 'Name',
  accountNameHint: 'So heißt es in Listen und Auswertungen',
  accountIban: 'IBAN',
  accountIbanLocked: 'Nicht mehr änderbar – es gibt schon Bewegungen.',
  accountProfile: 'Importformat',
  accountProfileHint:
    'So liest BillJack deine Kontoauszüge. Beim Wechsel bleiben alle Bewegungen; Tage, die schon importiert sind, wählst du in der Vorschau selbst aus.',
  profileN26: 'N26 · CSV',
  profileCamt: 'CAMT.053 · XML (alle Banken)',
  profileCustom: 'CSV (eigene Zuordnung)',
  mappingLabel: 'Spaltenzuordnung',
  mappingNone: 'Noch keine – du legst sie beim ersten Import fest.',
  mappingSet: 'Festgelegt am {date}',
  mappingSetBy: 'Festgelegt am {date} von {name}',
  mappingRedo: 'Zuordnung neu festlegen',
  mappingLoadError: 'Die Zuordnung konnte nicht geladen werden.',
  mappingSummaryLabel: 'Aktuelle Spaltenzuordnung',
  accountBalanceSection: 'Kontostand',
  accountOpening: 'Anfangsbestand',
  accountOpeningHint: 'Kontostand vor der ersten Bewegung in BillJack',
  accountOpeningDate: 'am',
  accountOpeningDateHint: 'Tag vor der ersten importierten Bewegung',
  accountBankBalance: 'Saldo laut Bank',
  accountBankBalanceHint: 'Optional – BillJack vergleicht und warnt bei einer Differenz',
  accountBankDate: 'am',
  accountBalanceRule: 'Kontostand = Anfangsbestand + alle Bewegungen.',
  accountDifferenceWarning:
    'Prüfen: BillJack rechnet {balance} – Differenz {difference}. Fehlt eine Bewegung? Importiere den Kontoauszug noch einmal.',
  accountSave: 'Speichern',
  accountCreate: 'Konto anlegen',
  accountCreated: 'Konto angelegt',
  accountSaved: 'Konto gespeichert',
  accountNameTaken: 'Diesen Namen gibt es schon. Wähle einen anderen.',
  accountIbanLockedError: 'Die IBAN kann nicht mehr geändert werden.',
  accountArchive: 'Archivieren',
  accountUnarchive: 'Wiederherstellen',
  accountArchivedToast: 'Konto archiviert',
  accountUnarchived: 'Konto wiederhergestellt',
  accountNotArchivable:
    'Das Konto lässt sich nicht archivieren: Es hat noch offene Bewegungen oder ist ein eingebautes Konto.',
  accountArchivedNote: 'Dieses Konto ist archiviert.',
  needName: 'Gib dem Konto einen Namen.',
  needIban: 'Gib die IBAN des Kontos an.',
  badIban: 'Das ist keine gültige IBAN.',
  needDate: 'Gib ein Datum an.',
  needAmount: 'Gib einen Betrag an.',
  amountPositive: 'Der Betrag muss größer als 0 sein.',
  pairBankBalance: 'Saldo und Datum gehören zusammen.',
  formErrors: {
    one: '{count} Angabe fehlt oder ist falsch',
    other: '{count} Angaben fehlen oder sind falsch',
  },

  // import (SCR-41)
  importTitle: 'Kontoauszug importieren',
  importBreadcrumb: 'Bank',
  importStepOf: 'Schritt {step} von 3 · {name}',
  stepPickName: 'Datei wählen',
  stepPreviewName: 'Vorschau',
  stepResultName: 'Ergebnis',
  stepsLabel: 'Schritte des Imports',
  step1: '1 Datei wählen',
  step2: '2 Vorschau',
  step3: '3 Ergebnis',
  stepMapOf4: '2 Spalten zuordnen',
  stepPreviewOf4: '3 Vorschau',
  stepResultOf4: '4 Ergebnis',

  // mapping step (custom_csv)
  importFormatCustom: 'CSV (eigene Zuordnung)',
  importFormatCustomDetail: 'Spalten nach deiner gespeicherten Zuordnung',
  importFormatCustomFirst: 'Beim ersten Import ordnest du die Spalten einmal zu.',
  mapTitle: 'Spalten zuordnen',
  mapIntro:
    'BillJack hat die Datei gelesen und schlägt eine Zuordnung vor. Prüfe sie: unten siehst du die ersten Zeilen so, wie BillJack sie importieren würde. Gespeichert wird erst mit „Weiter“.',
  mapFileSection: 'Datei',
  mapFormatSection: 'Datum und Betrag',
  mapColumnsSection: 'Spalten',
  mapPreviewSection: 'So liest BillJack die ersten Zeilen',
  mapEncoding: 'Zeichensatz',
  mapEncodingUtf8: 'UTF-8',
  mapEncodingWindows: 'Windows-1252 (ältere Exporte)',
  mapEncodingBroken: 'Die Datei ist kein UTF-8. Wähle Windows-1252.',
  mapDelimiter: 'Trennzeichen',
  mapDelimiterSemicolon: 'Semikolon ( ; )',
  mapDelimiterComma: 'Komma ( , )',
  mapDelimiterTab: 'Tabulator',
  mapHeaderRow: 'Kopfzeile in Zeile',
  mapHeaderRowHint: 'Alles darüber wird übersprungen.',
  mapHeaderMissing: 'In dieser Zeile steht nichts. Wähle die Zeile mit den Spaltennamen.',
  mapFooterRows: 'Zeilen am Ende auslassen',
  mapFooterRowsHint: 'Etwa eine Summen- oder Saldozeile der Bank.',
  mapNumberInvalid: 'Gib eine ganze Zahl von {min} bis {max} ein.',
  mapDateFormat: 'Datumsformat',
  mapDecimal: 'Dezimaltrennzeichen',
  mapDecimalComma: 'Komma (1.234,56)',
  mapDecimalPoint: 'Punkt (1,234.56)',
  mapAmountKind: 'Betrag steht',
  mapAmountSigned: 'in einer Spalte mit Vorzeichen',
  mapAmountDebitCredit: 'in Soll und Haben',
  mapAmountIndicator: 'mit Kennzeichen-Spalte',
  mapDebitValues: 'Kennzeichen für Ausgang',
  mapDebitValuesHint:
    'Durch Komma getrennt, etwa S, Soll, D. Als Eingang gelten H, Haben, C, Credit, CR, Gutschrift und +; ein anderes Kennzeichen macht die Zeile unlesbar.',
  mapDebitValuesMissing: 'Nenne mindestens ein Kennzeichen für Ausgang.',
  fieldBookingDate: 'Buchungstag',
  fieldValueDate: 'Wertstellung',
  fieldCounterparty: 'Gegenpartei',
  fieldIban: 'IBAN der Gegenpartei',
  fieldReference: 'Verwendungszweck',
  fieldCurrency: 'Währung',
  fieldAmount: 'Betrag',
  fieldDebit: 'Soll (Ausgang)',
  fieldCredit: 'Haben (Eingang)',
  fieldIndicator: 'Kennzeichen Soll/Haben',
  fieldMissing: 'Wähle die Spalte für {field}.',
  mapMissing: 'Ordne noch zu: {fields}.',
  mapRowsUnreadable:
    'Mindestens eine der ersten Zeilen ist nicht lesbar. Prüfe Formate und Spalten.',
  mapNoRows: 'Unter der Kopfzeile steht keine Zeile mit Umsätzen.',
  mapPreviewEmpty:
    'Sobald Buchungstag und Betrag zugeordnet sind, siehst du hier die ersten Zeilen.',
  mapPreviewTable: 'Erste Zeilen der Datei',
  colRead: 'Gelesen',
  readOk: 'lesbar',
  readZero: 'Betrag 0 – wird nicht importiert',
  readProblem: '{problem} (Spalte „{column}“)',
  readProblemLine: '{problem}',
  mapContinue: 'Weiter',
  rowUnreadableTitle: 'Zeile {line} lässt sich nicht lesen',
  rowUnreadableText:
    '{problem} in Spalte „{column}“. Es wurde nichts gespeichert und nichts importiert – passe die Zuordnung an oder korrigiere die Datei.',
  rowUnreadableTextLine:
    '{problem}. Es wurde nichts gespeichert und nichts importiert – passe die Zuordnung an oder korrigiere die Datei.',
  mappingMissingTitle: 'Für dieses Konto gibt es noch keine Spaltenzuordnung',
  mappingMissingText: 'Wähle die Datei noch einmal; danach ordnest du die Spalten zu.',
  headerChangedTitle: 'Die Kopfzeile passt nicht zur gespeicherten Zuordnung',
  headerChangedText:
    'Gefunden: „{found}“. Gespeichert: „{expected}“. Hat die Bank ihren Export geändert? Lege die Zuordnung neu fest – es wurde nichts importiert.',
  nameColumnCount: 'Falsche Spaltenzahl',
  nameBookingDate: 'Buchungstag nicht lesbar',
  nameValueDate: 'Wertstellung nicht lesbar',
  nameAmount: 'Betrag nicht lesbar',
  nameZero: 'Betrag ist 0',
  nameOriginalAmount: 'Fremdwährungsbetrag nicht lesbar',
  nameCurrency: 'Währung ist nicht EUR',
  nameRate: 'Kurs nicht lesbar',
  nameCreditDebit: 'Kennzeichen Soll/Haben fehlt',
  importCancel: 'Abbrechen',
  importShowPreview: 'Vorschau anzeigen',
  importBack: 'Zurück',
  importConfirm: '{count} Bewegungen importieren',
  importConfirmOne: '1 Bewegung importieren',
  importConfirmStatement: 'Auszug ohne neue Bewegung übernehmen',
  importNothingNew: 'Nichts zu importieren',
  importNothingNewText:
    'Alle Zeilen dieser Datei sind schon vorhanden oder nicht lesbar. Es gibt nichts zu übernehmen.',
  importAfterBalance: 'Danach steht der Kontostand bei {balance}.',
  importAccount: 'Konto',
  importFile: 'Datei',
  importFormat: 'Format',
  importFormatN26: 'N26 (CSV)',
  importFormatDetail: '11 Spalten · Komma als Trenner · Datum JJJJ-MM-TT',
  importFormatCamt: 'CAMT.053 (XML)',
  importFormatCamtDetail:
    'Kontoauszug im Format camt.053 – im Onlinebanking meist unter „Export“ oder „Kontoauszug als XML“. Versionen 02, 04 und 08.',
  importHintCamt: 'XML, höchstens 5 MB',
  importFileNotXml: 'Das ist keine XML-Datei. Wähle den Kontoauszug mit der Endung .xml.',
  archiveTitle: 'Das ist ein ZIP-Archiv',
  archiveText: 'Bitte entpacke es und lade die XML-Datei darin hoch.',
  formatMismatchTitle: 'Die Datei passt nicht zum Importformat des Kontos',
  formatMismatchText:
    'Das Konto ist auf {expected} eingestellt, die Datei ist {found}. Stell das Importformat in den Kontoeinstellungen um oder wähle die passende Datei. Es wurde nichts importiert.',
  formatNameCsv: 'eine CSV-Datei',
  formatNameCamt: 'ein CAMT.053-Kontoauszug',
  formatUnsupportedTitle: 'Diese CAMT-Version kennt BillJack noch nicht',
  formatUnsupportedText:
    'BillJack liest Kontoauszüge im Format camt.053 in den Versionen 02, 04 und 08. Andere XML-Dateien (etwa camt.052 oder camt.054) nimmt es nicht. Es wurde nichts importiert.',
  xmlInvalidTitle: 'Die XML-Datei lässt sich nicht sicher lesen',
  xmlInvalidText:
    'Sie ist unvollständig, enthält eine DTD oder ist zu tief verschachtelt. Lade den Kontoauszug bei der Bank noch einmal herunter.',
  accountMismatchTitle: 'Der Kontoauszug gehört zu einem anderen Konto',
  accountMismatchText:
    'Die IBAN im Auszug ist nicht die dieses Kontos, fehlt oder die Datei enthält mehrere Konten. Wähle das richtige Konto oder die richtige Datei. Es wurde nichts importiert.',
  currencyTitle: 'Nur Kontoauszüge in Euro',
  currencyText:
    'Konto oder Buchungen der Datei sind in einer anderen Währung. Es wurde nichts importiert.',
  importNoBankAccountTitle: 'Noch kein Bankkonto zum Importieren',
  importNoBankAccountText: 'Lege zuerst ein Bankkonto mit Importprofil an.',
  importPickPrompt: 'CSV-Datei hierher ziehen oder',
  importHint: 'CSV, höchstens 5 MB',
  importFileReady: 'Bereit',
  importFileNotCsv: 'Das ist keine CSV-Datei. Wähle die Datei mit der Endung .csv.',
  importFileTooLarge: 'Die Datei ist größer als 5 MB. Exportiere einen kürzeren Zeitraum.',
  importFileRemove: 'Datei entfernen',
  importChooseFile: 'Wähle zuerst eine Datei.',
  recentImports: 'Letzte Importe',
  recentEmpty: 'Noch kein Import in diesem Konto.',
  originalKept: 'Jede Originaldatei bleibt gespeichert.',
  colImportedAt: 'Am',
  colPeriod: 'Zeitraum',
  colFile: 'Datei',
  colNumbers: 'Zahlen',
  colDownload: 'Download',
  numbersCell: '{new} neu · {duplicate} vorhanden',
  numbersCellInvalid: '{new} neu · {duplicate} vorhanden · {invalid} fehlerhaft',
  download: 'Herunterladen',
  downloadLabel: '{file} herunterladen',
  wrongFormatTitle: 'Nichts wurde importiert',
  wrongFormatText:
    'Die Datei hat ein anderes Format als {format}. Es gibt keine halben Importe – dein Konto ist unverändert.',
  wrongFormatHeader:
    'Die Kopfzeile passt nicht zum Format {format}: gefunden „{found}“. Erwartet: „{expected}“. Exportiere bei der Bank im Format {format}.',
  headerEmpty: 'keine Kopfzeile',
  unreadableTitle: 'Die Datei lässt sich nicht lesen',
  unreadableText:
    'Sie ist keine UTF-8-Textdatei oder enthält außer der Kopfzeile keine Zeile. Exportiere sie bei der Bank noch einmal als CSV.',
  unreadableTextCustom:
    'Mit dem gespeicherten Zeichensatz und der Kopfzeile ergibt sie keine Tabelle mit Umsätzen. Prüfe die Datei oder lege die Zuordnung neu fest.',
  tooManyRowsTitle: 'Die Datei hat zu viele Zeilen',
  tooManyRowsText:
    'Eine Datei darf höchstens {max} Zeilen haben. Exportiere einen kürzeren Zeitraum.',
  markupTitle: 'Die Datei wurde abgelehnt',
  markupText:
    'Sie ist keine CSV-Datei, sondern beginnt wie eine Webseite. Exportiere den Kontoauszug bei deiner Bank neu als CSV.',
  fileTooLargeTitle: 'Die Datei ist zu groß',
  accountNotImportableTitle: 'Dieses Konto nimmt keine Kontoauszüge',
  importFailedTitle: 'Der Import hat nicht geklappt',
  importFailedText: 'Es wurde nichts gespeichert. Versuche es erneut.',
  fileChangedTitle: 'Die Datei hat sich geändert',
  fileChangedText: 'Wähle die Datei noch einmal und prüfe die Vorschau.',
  previewRows: 'Zeilen in der Datei',
  previewNew: 'Neu',
  previewNewSub: 'werden angelegt',
  previewDuplicate: 'Bereits vorhanden',
  previewDuplicateSub: 'aus früheren Importen',
  previewInvalid: 'Fehlerhaft',
  previewInvalidNone: 'alle Zeilen lesbar',
  previewInvalidSome: 'werden übersprungen',
  previewPeriod: '{from}–{to}',
  backfillTitle: '{count} neue Zeilen liegen zwischen {from} und {to}',
  backfillText: 'Dieser Zeitraum fehlte bisher – hier wird eine Lücke gefüllt.',
  importedBeforeTitle: 'Diese Datei wurde am {date} schon importiert',
  importedBeforeText: 'Zeilen, die schon da sind, werden übersprungen.',
  newRowsLabel: 'Neue Bewegungen',
  newRowsMore: 'Gezeigt werden die neuesten {shown} von {total} neuen Bewegungen.',
  invalidRowsTitle: 'Nicht lesbare Zeilen',
  invalidRowsText:
    'Diese Zeilen werden übersprungen. Der Zeitraum der Datei gilt dann nicht als lückenlos abgedeckt. Korrigiere sie in der Datei und importiere noch einmal – dann kommen genau sie dazu.',
  invalidRowsMore: 'Gezeigt werden die ersten {shown} von {total} fehlerhaften Zeilen.',
  invalidRowsLabel: 'Fehlerhafte Zeilen',
  colLine: 'Zeile',
  colEntry: 'Buchung',
  previewEntries: 'Buchungen im Auszug',
  statementLabel: 'Angaben des Kontoauszugs',
  statementPeriod: 'Zeitraum laut Auszug',
  statementClosing: 'Endsaldo laut Bank',
  statementClosingValue: '{amount} am {date}',
  statementClosingNone: 'nicht angegeben',
  statementClosingStored: 'wird als „Saldo laut Bank“ übernommen',
  statementClosingOlder: 'älter als der gespeicherte Saldo – wird nicht übernommen',
  statementPending: 'Vorgemerkte Buchungen',
  statementPendingValue: {
    one: '1 übersprungen – sie kommt mit dem nächsten Auszug',
    other: '{count} übersprungen – sie kommen mit dem nächsten Auszug',
  },
  statementPossibly: 'Möglicherweise schon vorhanden',
  statementPossiblyValue: '{count} abgewählt',
  balancesOffTitle: 'Die Salden des Auszugs gehen nicht auf',
  balancesOffText:
    'Anfangssaldo und Buchungen ergeben nicht den Endsaldo. Prüfe nach dem Import die Differenz zum „Saldo laut Bank“.',
  possiblyTitle: 'Möglicherweise schon vorhanden',
  possiblyText:
    'Diese Buchungen liegen bis {date} – bis dahin hast du dieses Konto in einem anderen Format importiert. Sie sind deshalb abgewählt. Wähle nur die aus, die in BillJack noch fehlen.',
  possiblyMore: 'Gezeigt werden die ersten {shown} von {total}.',
  possiblyRowLabel: 'Buchung vom {date} über {amount} übernehmen',
  possiblyChosen: { one: '1 zusätzlich ausgewählt', other: '{count} zusätzlich ausgewählt' },
  colProblem: 'Problem',
  colRaw: 'Inhalt',
  sumRow: '{count} neue Bewegungen · Eingänge {in} · Ausgänge {out}',
  skippedNote: '{count} bereits vorhandene Zeilen werden übersprungen.',
  problemColumnCount: 'Falsche Spaltenzahl ({value} statt 11)',
  problemBookingDate: 'Buchungstag nicht lesbar: {value}',
  problemValueDate: 'Wertstellung nicht lesbar: {value}',
  problemAmount: 'Betrag nicht lesbar: {value}',
  problemAmountEmpty: 'Betrag fehlt',
  problemZero: 'Betrag ist 0',
  problemOriginalAmount: 'Fremdwährungsbetrag nicht lesbar: {value}',
  problemCurrency: 'Währung nicht lesbar: {value}',
  problemRate: 'Kurs nicht lesbar: {value}',
  problemCreditDebit: 'Soll/Haben nicht lesbar: {value}',
  resultTitle: { one: '1 Bewegung importiert', other: '{count} Bewegungen importiert' },
  resultNothing: 'Keine neue Bewegung',
  resultText: 'Die Datei wurde gespeichert. Jede Originaldatei bleibt erhalten.',
  resultView: 'Bewegungen ansehen',
  resultAgain: 'Weitere Datei importieren',
  resultFacts: 'Import vom {date}',
  factAccount: 'Konto',
  factFile: 'Datei',
  factPeriod: 'Zeitraum',
  factCreated: 'Angelegt',
  factCreatedValue: '{new} · {duplicate} übersprungen · {invalid} fehlerhaft',
  factIn: 'Eingänge',
  factOut: 'Ausgänge',
  factBefore: 'Kontostand vorher',
  factAfter: 'Kontostand jetzt',
  working: 'Wird gelesen …',

  // history
  historyTitle: 'Import-Historie',
  historySubtitle: 'Jede Originaldatei bleibt gespeichert.',
  historyBack: 'Bank',
  historyEmptyTitle: 'Noch kein Import',
  historyEmptyText:
    'Sobald du einen Kontoauszug importierst, steht er hier – mit der Originaldatei.',
  historyError: 'Die Historie konnte nicht geladen werden',
  historyTable: 'Importe',
  historyPlural: 'Importe',
  loadMore: 'Mehr laden',
  accountFilterLabel: 'Konto',

  // statement coverage (R-BANK-07)
  covTitle: 'Abdeckung der Kontoauszüge',
  covSubtitle:
    'Welche Zeiträume deine Kontoauszüge abdecken. Fehlt dazwischen etwas, ist das ein Hinweis – nie eine Sperre.',
  covYearLabel: 'Jahr',
  covTimelineTitle: 'Kontoauszüge {year}',
  covError: 'Die Abdeckung konnte nicht geladen werden',
  covNone: 'Noch kein Kontoauszug importiert',
  covNoneText: 'Für „{account}“ gibt es noch keinen Import. Importiere den ersten Kontoauszug.',
  covStale: 'Der letzte Kontoauszug endet vor {count} Tagen',
  covStaleText: 'Zuletzt abgedeckt: {date}. Importiere den aktuellen Auszug.',
  covNoSegments: 'Für {year} gibt es keine Angaben zu diesem Konto.',
  covImport: 'Auszug importieren',
  covConfirmAction: 'Keine Bewegungen in diesem Zeitraum',
  covWithdraw: 'Zurücknehmen',
  covWithdrawLabel: 'Zurücknehmen: Bestätigung für {period}',
  covImportLabel: 'Auszug importieren: {period}',
  covConfirmActionLabel: 'Keine Bewegungen in diesem Zeitraum: {period}',
  covDialogTitle: 'Keine Bewegungen in diesem Zeitraum?',
  covDialogText:
    'Du bestätigst, dass das Konto „{account}“ vom {period} keine Bewegungen hatte. Name und Zeitpunkt werden protokolliert. Du kannst die Bestätigung später zurücknehmen.',
  covDialogConfirm: 'Keine Bewegungen bestätigen',
  covConfirmed: 'Keine Bewegungen für {period} bestätigt.',
  covWithdrawn: 'Bestätigung für {period} zurückgenommen.',
  covErrMovements: 'In diesem Zeitraum hat das Konto Bewegungen',
  covErrMovementsText:
    'Dann fehlt kein Kontoauszug – oder du hast Bewegungen von Hand erfasst. Importiere den Auszug stattdessen.',
  covErrFuture: 'Der Zeitraum darf nicht in der Zukunft enden',
  covErrAlready: 'Diese Bestätigung ist schon zurückgenommen',
  covErrOther: 'Das hat nicht geklappt. Versuche es erneut.',
  covPeriod: '{from} – {to}',
  covIncomplete: 'Import {period} unvollständig',
  covIncompleteText:
    'Nicht lesbare Zeilen übersprungen: {count}. Der Zeitraum ist damit nicht lückenlos – korrigiere die Datei und importiere sie noch einmal.',
});

export const bankText = createTranslator(bankMessages);

type MessageKey = Extract<keyof typeof bankMessages, string>;

export const STATE_TEXT = {
  open: 'stateOpen',
  partial: 'statePartial',
  allocated: 'stateAllocated',
  ignored: 'stateIgnored',
} as const satisfies Record<TransactionState, MessageKey>;

export const TYPE_TEXT = {
  transfer: 'typeTransfer',
  direct_debit: 'typeDirectDebit',
  card: 'typeCard',
  card_refund: 'typeCardRefund',
  reward: 'typeReward',
  fee: 'typeFee',
  cash: 'typeCash',
  other: 'typeOther',
} as const satisfies Record<TransactionType, MessageKey>;

export const IGNORE_REASON_TEXT = {
  own_transfer: 'ignoreReasonOwnTransfer',
  bank_duplicate: 'ignoreReasonBankDuplicate',
  private: 'ignoreReasonPrivate',
  other: 'ignoreReasonOther',
  legacy: 'ignoreReasonLegacy',
} as const satisfies Record<TransactionIgnoreReason, MessageKey>;

/** The reason of an unreadable line, in words. */
export function problemText(problem: ImportRowProblem, value: string | null): string {
  const shown = value ?? '';
  switch (problem) {
    case 'column_count':
      return bankText('problemColumnCount', { value: shown });
    case 'booking_date_invalid':
      return bankText('problemBookingDate', { value: shown });
    case 'value_date_invalid':
      return bankText('problemValueDate', { value: shown });
    case 'amount_invalid':
      return shown === ''
        ? bankText('problemAmountEmpty')
        : bankText('problemAmount', { value: shown });
    case 'amount_zero':
      return bankText('problemZero');
    case 'original_amount_invalid':
      return bankText('problemOriginalAmount', { value: shown });
    case 'currency_invalid':
      return bankText('problemCurrency', { value: shown });
    case 'exchange_rate_invalid':
      return bankText('problemRate', { value: shown });
    case 'credit_debit_invalid':
      return bankText('problemCreditDebit', { value: shown });
  }
}

/** The reason of an unreadable line without its value (the mapping step, a refused file). */
export function problemName(problem: ImportRowProblem): string {
  switch (problem) {
    case 'column_count':
      return bankText('nameColumnCount');
    case 'booking_date_invalid':
      return bankText('nameBookingDate');
    case 'value_date_invalid':
      return bankText('nameValueDate');
    case 'amount_invalid':
      return bankText('nameAmount');
    case 'amount_zero':
      return bankText('nameZero');
    case 'original_amount_invalid':
      return bankText('nameOriginalAmount');
    case 'currency_invalid':
      return bankText('nameCurrency');
    case 'exchange_rate_invalid':
      return bankText('nameRate');
    case 'credit_debit_invalid':
      return bankText('nameCreditDebit');
  }
}
