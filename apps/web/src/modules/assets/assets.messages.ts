// Texts of the fixed assets (Du-form, German). BillJack shows how an asset is written off and
// where the numbers come from; it gives no tax advice – the texts describe, none recommends.
import { createTranslator, defineMessages } from '../../i18n/index.ts';

export const assetMessages = defineMessages({
  // navigation and commands
  navLabel: 'Anlagen',
  listTitle: 'Anlageverzeichnis',
  listTitleYear: 'Anlageverzeichnis {year}',
  listSubtitle: 'Anlagegüter mit Buchwert, Abschreibung und Abgang des Jahres',
  newTitle: 'Anlagegut anlegen',
  detailBack: 'Anlageverzeichnis',
  toListCommand: 'Zum Anlageverzeichnis',
  yearLabel: 'Jahr',

  // register
  registerLabel: 'Anlagegüter des Jahres',
  colName: 'Anlagegut',
  colAcquired: 'Anschaffung',
  colStart: 'Buchwert 01.01.',
  colAddition: 'Zugang',
  colDepreciation: 'AfA',
  colDisposal: 'Abgang',
  colEnd: 'Buchwert 31.12.',
  total: 'Summe',
  stackNote: 'Beträge: Buchwert am 31.12. Alle Spalten stehen auf der Seite des Anlageguts.',
  emptyTitle: 'Keine Anlagegüter in diesem Jahr',
  emptyText:
    'Ein Anlagegut legst du an einem festgeschriebenen Beleg an: Position öffnen, „Als Anlagegut führen“.',
  loadingWhat: 'Anlagegüter',
  loadFailed: 'Das Anlageverzeichnis konnte nicht geladen werden.',
  retry: 'Erneut versuchen',
  pdf: 'Als PDF',
  lockedTitle: '{year} ist abgeschlossen – das Verzeichnis zeigt den Stand des Abschlusses.',
  pendingTitle: {
    one: 'Die Abschreibung von {count} Anlagegut ist für {year} noch nicht gebucht ({amount}).',
    other:
      'Die Abschreibung von {count} Anlagegütern ist für {year} noch nicht gebucht ({amount}).',
  },
  pendingText:
    'Gebucht wird zum 31.12. – für vergangene Jahre jede Nacht von selbst. Vor dem Jahresabschluss kannst du das laufende Jahr hier buchen.',
  bookNow: 'Jetzt buchen',
  bookedToast: {
    one: '{count} Abschreibung gebucht.',
    other: '{count} Abschreibungen gebucht.',
  },
  nothingToBook: 'Es war nichts zu buchen.',
  disposedOn: 'Abgang am {date}',

  // detail
  factsTitle: 'Angaben',
  factReceipt: 'Beleg',
  factReceiptLink: 'Beleg öffnen',
  factAcquired: 'Angeschafft am',
  factCost: 'Anschaffungskosten',
  factInputTax: 'davon Umsatzsteuer laut Beleg',
  factPrivate: 'Privatanteil',
  factPrivateValue: '{pct} % ({amount})',
  factBasis: 'Abzuschreiben',
  factMethod: 'Abschreibung',
  factCategory: 'Kategorie',
  factBooked: 'Bisher abgeschrieben',
  factBookValue: 'Buchwert heute',
  factNote: 'Notiz',
  scheduleTitle: 'Abschreibungsplan',
  scheduleLabel: 'Abschreibung je Jahr',
  colYear: 'Jahr',
  colMonths: 'Monate',
  colPlanned: 'Plan',
  colBooked: 'Gebucht',
  colBookValue: 'Buchwert Ende',
  yearLocked: 'abgeschlossen',
  yearPending: 'offen: {amount}',
  disposalTitle: 'Abgang',
  disposalFacts: 'Am {date} · Erlös {proceeds} · Restbuchwert {bookValue}',
  disposalFactsWithdrawal:
    'Am {date} ins Privatvermögen übernommen · Wert {proceeds} · Restbuchwert {bookValue}',
  edit: 'Bearbeiten',
  dispose: 'Abgang erfassen',
  remove: 'Entfernen',
  notEditable:
    'Tag, Methode, Nutzungsdauer und Kategorie sind fest: eine Buchung liegt in einem abgeschlossenen Jahr oder das Anlagegut ist abgegangen.',
  notFound: 'Dieses Anlagegut gibt es nicht (mehr).',

  method_linear: 'linear, {months} Monate',
  method_gwg: 'geringwertiges Wirtschaftsgut, im Jahr der Anschaffung voll',
  method_one_year_digital: 'Computer oder Software, im Jahr der Anschaffung voll',

  // form (new and edit)
  fieldName: 'Bezeichnung',
  fieldAcquired: 'Angeschafft am',
  fieldAcquiredHint: 'Der Tag der Lieferung – ab diesem Monat wird abgeschrieben.',
  fieldMethod: 'Abschreibung',
  fieldLife: 'Nutzungsdauer in Monaten',
  fieldLifeHint:
    'Die betriebsgewöhnliche Nutzungsdauer laut AfA-Tabelle des BMF; BillJack schlägt nur für Computer und Software etwas vor.',
  fieldCategory: 'Kategorie der Abschreibung',
  fieldNote: 'Notiz',
  suggestion_computer_hardware: 'Computer-Hardware: 12 Monate',
  suggestion_software: 'Software: 12 Monate',
  option_linear: 'Linear über die Nutzungsdauer',
  option_gwg: 'Geringwertiges Wirtschaftsgut (sofort)',
  option_one_year_digital: 'Computer oder Software (ein Jahr)',
  save: 'Speichern',
  create: 'Anlegen',
  cancel: 'Abbrechen',
  required: 'Bitte ausfüllen.',
  lifeInvalid: 'Bitte eine Zahl von 1 bis 1200 eingeben.',
  createdToast: 'Anlagegut angelegt.',
  savedToast: 'Änderungen gespeichert.',
  prefillFailed: 'Die Position konnte nicht geladen werden.',
  fromReceipt: 'Aus Beleg „{receipt}“: {amount}',
  alreadyAsset: 'Diese Position wird schon als Anlagegut geführt.',
  openAsset: 'Anlagegut öffnen',

  // threshold hints (R-AFA-01, R-BEL-08)
  class_work_equipment:
    'Netto {amount}: bis 250 € ist das ein Arbeitsmittel und gleich eine Betriebsausgabe – ein Anlagegut ist nicht nötig.',
  class_low_value:
    'Netto {amount}: bis 800 € darf es als geringwertiges Wirtschaftsgut im Jahr der Anschaffung voll abgeschrieben werden.',
  class_asset:
    'Netto {amount}: über 800 € wird es über die Nutzungsdauer abgeschrieben (Computer und Software ausgenommen).',
  netFromGross:
    'Der Beleg nennt keine Umsatzsteuer; verglichen wird mit dem Bruttobetrag. Prüfe die Grenze selbst.',
  privateHint: 'Privatanteil {pct} %: abgeschrieben werden {amount}.',
  gwgRefused:
    'Über 800 € netto ist das kein geringwertiges Wirtschaftsgut: Abgeschrieben wird linear über die Nutzungsdauer, bei Computer oder Software auch „Computer oder Software (ein Jahr)“.',
  gwgConfirm: 'Der Preis enthält Umsatzsteuer; netto liegt er bei höchstens 800 €.',
  gwgConfirmHint:
    'Der Beleg nennt keine Umsatzsteuer. Ohne diese Bestätigung zählt der Bruttobetrag, und über 800 € geht die Sofortabschreibung nicht.',

  // disposal (R-AFA-03)
  disposeTitle: 'Abgang erfassen',
  disposeText:
    'Abgeschrieben wird bis zum Monat des Abgangs, der Restbuchwert wird an dem Tag zur Betriebsausgabe.',
  fieldDisposalKind: 'Wie ist es abgegangen?',
  disposalKind_sale: 'Verkauft',
  disposalKind_withdrawal: 'Ins Privatvermögen übernommen',
  disposalKind_scrapped: 'Verschrottet, entsorgt oder verloren – ohne Erlös',
  fieldDisposedOn: 'Tag des Abgangs',
  fieldProceeds: 'Erlös',
  fieldProceedsHint:
    'Der Erlös kommt als Zahlung herein: Ordne die Bankbewegung der Kategorie „Verkauf von Anlagevermögen“ zu – oder nenne unten die Rechnung, mit der du verkauft hast.',
  fieldWithdrawalValue: 'Wert am Tag der Entnahme',
  fieldWithdrawalValueHint:
    'Es fließt kein Geld. Der Wert des Gegenstands an diesem Tag zählt als Betriebseinnahme in der Zeile „Veräußerung oder Entnahme von Anlagevermögen“.',
  withdrawalZero: 'Der Gegenstand hat an diesem Tag keinen Wert.',
  withdrawalZeroHint: 'Schreib in die Notiz, warum – zum Beispiel defekt.',
  withdrawalZeroRequired: 'Gib den Wert ein oder bestätige, dass er 0 € ist.',
  withdrawalReasonRequired: 'Schreib dazu, warum der Wert 0 € ist.',
  fieldSaleInvoice: 'Rechnung des Verkaufs',
  fieldSaleInvoiceHint:
    'Hast du mit einer Rechnung verkauft, nenne sie: Ihre Zahlung zählt dann in der Zeile „Veräußerung oder Entnahme von Anlagevermögen“ und nicht zum Gesamtumsatz der Kleinunternehmerregelung.',
  saleInvoiceNone: 'Ohne Rechnung',
  saleInvoiceOption: '{number} · {recipient} · {amount}',
  disposeConfirm: 'Abgang buchen',
  disposedToast: 'Abgang gebucht.',

  // removal
  removeTitle: 'Anlagegut entfernen?',
  removeText:
    'Es ist noch keine Abschreibung gebucht. Der Beleg bleibt, wie er ist; die Ausgabe zählt dann wieder voll im Jahr der Zahlung.',
  removeConfirm: 'Entfernen',
  removedToast: 'Anlagegut entfernt.',

  // errors
  error_ASSET_ITEM_NOT_ELIGIBLE:
    'Diese Position kann kein Anlagegut werden – nur Positionen festgeschriebener Ausgabenbelege mit Betrag.',
  error_ASSET_ITEM_TAKEN: 'Diese Position wird schon als Anlagegut geführt.',
  error_ASSET_YEAR_LOCKED: 'Das Jahr {year} ist abgeschlossen – dort ändert sich nichts mehr.',
  error_ASSET_DISPOSED: 'Das Anlagegut ist schon abgegangen.',
  error_ASSET_HAS_BOOKINGS:
    'Es ist schon Abschreibung gebucht – entfernen geht nicht mehr. Erfasse stattdessen einen Abgang.',
  error_ASSET_LOW_VALUE_LIMIT:
    'Sofort abschreiben geht nur bis 800 € netto (hier {amount}). Wähle „Linear über die Nutzungsdauer“ oder bei Computer und Software „Computer oder Software (ein Jahr)“.',
  error_ASSET_LOW_VALUE_CONFIRM:
    'Bestätige, dass der Preis Umsatzsteuer enthält und netto höchstens 800 € beträgt – sonst zählt der Bruttobetrag.',
  error_ASSET_SALE_INVOICE_INVALID:
    'Diese Rechnung kann nicht die Rechnung des Verkaufs sein – nur festgeschriebene, nicht stornierte Rechnungen.',
  error_ASSET_SALE_INVOICE_TAKEN:
    'Diese Rechnung gehört schon zum Abgang eines anderen Anlageguts.',
  error_FORBIDDEN: 'Dafür fehlt dir die Berechtigung.',
  error_other: 'Das hat nicht geklappt. Versuche es noch einmal.',

  // receipt detail (RCP-16)
  receiptCardTitle: 'Anlagegüter',
  receiptCardText:
    'Was über mehrere Jahre genutzt wird und netto mehr als 800 € kostet, wird abgeschrieben statt sofort als Ausgabe gezählt.',
  receiptItemAction: 'Als Anlagegut führen',
  receiptItemAsset: 'Anlagegut: {name}',
  receiptItemLabel: '{name} · {amount}',
});

export const assetText = createTranslator(assetMessages);
