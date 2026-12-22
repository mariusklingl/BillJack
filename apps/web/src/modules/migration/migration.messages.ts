// Texts of the data takeover (MIG-01 … MIG-05). German, Du-form. The report
// speaks of line numbers and reasons – never of the content of a line.
import { createTranslator, defineMessages } from '../../i18n/index.ts';

export const migrationMessages = defineMessages({
  pageTitle: 'Datenübernahme',
  lead: 'Zieh von einem anderen Programm um: Kontakte und Produkte aus einer CSV-Datei, alte Rechnungen mit ihrem PDF und die Startwerte deiner Nummernkreise. Erst eine Vorschau, dann übernehmen – eine zweite Übernahme derselben Datei legt nichts doppelt an.',
  ownerOnly: 'Die Datenübernahme ist Eigentümern und Verwaltern vorbehalten.',
  loading: 'Wird geladen',
  loadFailed: 'Konnte nicht geladen werden',
  loadFailedText: 'Prüfe deine Verbindung und versuch es noch einmal.',
  retry: 'Erneut versuchen',

  // ── numbers ──
  numbersTitle: 'Startwerte der Nummernkreise',
  numbersDescription:
    'Zuerst die Startwerte: Sie lassen sich nur setzen, solange BillJack noch keine Nummer dieses Kreises vergeben hat. Danach sind sie festgeschrieben.',
  numbersLabel: 'Nummernkreise',
  colRange: 'Nummernkreis',
  colFormat: 'Format',
  colNext: 'Nächste Nummer',
  colNewStart: 'Neuer Startwert',
  rangeInvoice: 'Rechnungen',
  rangeCorrection: 'Korrekturen',
  rangeContact: 'Kontakte',
  rangeProduct: 'Produkte',
  setStart: 'Setzen',
  fixed: 'Festgeschrieben',
  startInvalid: 'Gib eine ganze Zahl von 1 bis 999.999.999 ein.',
  startSaved: 'Startwert gesetzt',
  startInUse: 'Nicht mehr änderbar',
  startInUseText: 'Aus diesem Nummernkreis wurde schon eine Nummer vergeben.',
  startLower: 'Zu niedrig',
  startLowerText:
    'Aus diesem Nummernkreis wurde schon eine Nummer vergeben. Der Wert kann nur noch erhöht werden.',
  startFailed: 'Konnte nicht gesetzt werden',
  startFailedText: 'Versuch es noch einmal.',

  // ── CSV import ──
  contactsTitle: 'Kontakte aus einer CSV-Datei',
  contactsDescription:
    'Aus jeder Zeile wird ein Kontakt: mit Firma eine Organisation, sonst eine Person. Ein Kontakt gilt als doppelt, wenn seine Kundennummer schon da ist – oder ohne Nummer Name und PLZ.',
  productsTitle: 'Produkte aus einer CSV-Datei',
  productsDescription:
    'Aus jeder Zeile wird ein Produkt. Ein Produkt gilt als doppelt, wenn seine Artikelnummer schon da ist – oder ohne Nummer sein Name.',
  legacyTitle: 'Alte Rechnungen',
  legacyDescription:
    'Die Liste deiner alten Rechnungen als CSV, dazu die Original-PDFs. Jede übernommene Rechnung ist festgeschrieben und unveränderlich; korrigiert wird sie nur durch eine Stornorechnung. Übernommen werden Bruttobetrag und offener Betrag – die Steueraufteilung steht im PDF.',
  fileLabel: 'CSV-Datei',
  fileHint: 'CSV, höchstens 5 MB',
  fileTooLarge: 'Die Datei ist größer als 5 MB.',
  fileNotCsv: 'Das ist keine CSV-Datei.',
  analyzing: 'Datei wird gelesen',
  unreadableEmpty: 'Die Datei hat keine Zeilen unter der Kopfzeile.',
  unreadableHeaderMissing: 'In der gewählten Zeile steht keine Kopfzeile.',
  unreadableTooManyRows: 'Die Datei hat mehr als 5.000 Zeilen. Teile sie auf.',
  unreadableEncoding: 'Die Datei ist nicht in dieser Zeichenkodierung gespeichert.',
  unreadableNotPdf: 'Das ist kein PDF.',
  analyzeFailed: 'Die Datei konnte nicht gelesen werden',
  analyzeFailedText: 'Prüfe die Datei und versuch es noch einmal.',

  mapIntro:
    'Ordne zu, welche Spalte deiner Datei zu welchem Feld gehört. Was BillJack vorschlägt, ist nur ein Vorschlag – prüfe es an den Beispielwerten.',
  mapFileSection: 'Datei',
  mapEncoding: 'Zeichenkodierung',
  mapEncodingUtf8: 'UTF-8',
  mapEncodingWindows: 'Windows-1252',
  mapDelimiter: 'Trennzeichen',
  mapDelimiterSemicolon: 'Semikolon ( ; )',
  mapDelimiterComma: 'Komma ( , )',
  mapDelimiterTab: 'Tabulator',
  mapHeaderRow: 'Kopfzeile',
  mapHeaderRowHint: 'In welcher Zeile stehen die Spaltennamen?',
  mapFooterRows: 'Zeilen am Ende überspringen',
  mapFooterRowsHint: 'Summenzeilen o. Ä.',
  mapFormatsSection: 'Formate',
  mapDateFormat: 'Datumsformat',
  mapDecimal: 'Dezimaltrennzeichen',
  mapDecimalComma: 'Komma (1.234,56)',
  mapDecimalPoint: 'Punkt (1,234.56)',
  mapMissing: 'Es fehlt noch: {fields}',
  mapNameMissing: 'Ordne mindestens Firma, Name oder Nachname zu.',
  mapEncodingBroken: 'Die Datei ist in dieser Kodierung nicht lesbar. Probier die andere.',
  mapHeaderBroken: 'In dieser Zeile steht keine Kopfzeile.',
  fieldMissing: '{field} fehlt',
  preview: 'Vorschau',
  back: 'Andere Datei',

  // ── fields ──
  fieldNumber: 'Nummer',
  fieldOrganizationName: 'Firma',
  fieldName: 'Name (Vor- und Nachname)',
  fieldFirstName: 'Vorname',
  fieldLastName: 'Nachname',
  fieldStreet: 'Straße',
  fieldZip: 'PLZ',
  fieldCity: 'Ort',
  fieldCountry: 'Land',
  fieldEmail: 'E-Mail',
  fieldPhone: 'Telefon',
  fieldVatId: 'USt-IdNr.',
  fieldNotes: 'Notiz',
  fieldDescription: 'Beschreibung',
  fieldUnit: 'Einheit',
  fieldPrice: 'Preis',
  fieldKind: 'Art (Dienstleistung/Artikel)',
  fieldInvoiceDate: 'Rechnungsdatum',
  fieldServiceDate: 'Leistungsdatum',
  fieldDueDate: 'Fälligkeit',
  fieldGross: 'Bruttobetrag',
  fieldOpen: 'Offener Betrag',
  fieldRecipientName: 'Empfänger',
  fieldCustomerNumber: 'Kundennummer',
  fieldSubject: 'Betreff',
  fieldPdfName: 'PDF-Dateiname',

  // ── report ──
  reportTitle: 'Vorschau – es wurde nichts geändert',
  reportDoneTitle: 'Übernommen',
  reportTotals: '{rows} Zeilen: {create} neu, {duplicate} schon da, {invalid} nicht lesbar.',
  reportOpenSum: 'Offene Beträge zusammen: {amount}',
  reportLabel: 'Zeilen des Berichts',
  reportTruncated: 'Nur die ersten {count} Zeilen des Berichts werden gezeigt.',
  colLine: 'Zeile',
  colOutcome: 'Ergebnis',
  colReason: 'Grund',
  outcomeCreate: 'Neu',
  outcomeDuplicate: 'Schon da',
  outcomeInvalid: 'Nicht lesbar',
  reasonNumberExists: 'Die Nummer gibt es schon.',
  reasonDuplicateInFile: 'Steht weiter oben in der Datei schon einmal.',
  reasonSameNameExists: 'Name und PLZ gibt es schon.',
  reasonNameMissing: 'Es fehlt ein Name.',
  reasonNumberInvalid: 'Die Nummer ist nicht zulässig.',
  reasonPriceInvalid: 'Der Preis ist keine Zahl.',
  reasonAmountInvalid: 'Ein Betrag ist keine Zahl.',
  reasonDateInvalid: 'Ein Datum ist kein Datum in diesem Format.',
  reasonEmailInvalid: 'Die E-Mail-Adresse ist ungültig.',
  reasonVatIdInvalid: 'Die USt-IdNr. ist ungültig.',
  reasonCountryInvalid: 'Das Land ist kein Ländercode.',
  reasonOpenExceedsGross: 'Der offene Betrag ist größer als der Bruttobetrag.',
  reasonAddressIncomplete: 'Straße, PLZ und Ort gehören zusammen.',
  reasonRowUnreadable: 'Die Zeile ist nicht lesbar.',
  nothingToCreate: 'Nichts Neues zu übernehmen.',
  import: 'Jetzt übernehmen',
  imported: 'Übernommen',
  importedText: '{count} neu angelegt.',
  importFailed: 'Konnte nicht übernommen werden',
  importFailedText: 'Es wurde nichts angelegt. Versuch es noch einmal.',
  mappingInvalid: 'Die Zuordnung passt nicht zur Datei.',

  // ── legacy ──
  pdfTitle: 'Original-PDFs',
  pdfHint: 'PDF, höchstens 25 MB; der Dateiname muss zur Spalte „PDF-Dateiname“ passen',
  pdfMatched: '{matched} von {total} PDFs zugeordnet.',
  colNumber: 'Nummer',
  colInvoiceDate: 'Datum',
  colGross: 'Brutto',
  colOpen: 'Offen',
  colPdf: 'PDF',
  pdfMissing: 'Fehlt',
  pdfOk: 'Zugeordnet',
  legacyImport: 'Rechnungen übernehmen',
  legacyProgress: '{done} von {total} übernommen',
  legacyDone: '{created} Rechnungen übernommen, {duplicates} waren schon da.',
  legacyRowFailed: 'Rechnung {number} konnte nicht übernommen werden.',
  legacyNeedsCompany:
    'Für diese Rechnung fehlt ein Steuerstatus zum Datum. Trag ihn unter Unternehmen nach.',
  legacyNotPdf: 'Zu {number} gehört kein PDF.',
  legacyUploadLabel: 'Original-PDFs hinzufügen',

  // ── summary ──
  summaryTitle: 'Abgleich',
  summaryDescription:
    'Vergleiche diese Zahlen mit deinem alten Programm: Anzahl und Summen der übernommenen Rechnungen.',
  summaryCount: 'Übernommene Rechnungen',
  summaryGross: 'Brutto zusammen',
  summaryOpen: 'Davon offen',
  runsTitle: 'Letzte Übernahmen',
  runsLabel: 'Übernahmen',
  runsEmpty: 'Noch nichts übernommen.',
  colWhen: 'Wann',
  colKind: 'Was',
  colCreated: 'Neu',
  colDuplicate: 'Schon da',
  colInvalid: 'Nicht lesbar',
  runContacts: 'Kontakte',
  runProducts: 'Produkte',
  runLegacy: 'Alte Rechnung',
  runNumber: 'Startwert',
  commandTitle: 'Datenübernahme',
});

export type MigrationMessageKey = keyof typeof migrationMessages;

export const migrationText = createTranslator(migrationMessages);

/** The text of a field of the mapping, by its key in the contract. */
export const fieldText = (key: string): string =>
  migrationText(`field${key[0]?.toUpperCase() ?? ''}${key.slice(1)}` as MigrationMessageKey);

/** The text of the reason a line is not created, by its key in the contract. */
export const reasonText = (reason: string): string =>
  migrationText(
    `reason${reason
      .split('_')
      .map((part) => part.slice(0, 1).toUpperCase() + part.slice(1))
      .join('')}` as MigrationMessageKey,
  );

/** Why a file cannot be read, by the reason of `MIGRATION_FILE_UNREADABLE`. */
export const unreadableText = (reason: string): string =>
  migrationText(
    `unreadable${reason
      .split('_')
      .map((part) => part.slice(0, 1).toUpperCase() + part.slice(1))
      .join('')}` as MigrationMessageKey,
  );
