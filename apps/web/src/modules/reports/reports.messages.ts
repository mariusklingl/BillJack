// Texts of the reports module (Du-form, German). BillJack shows the numbers of the form and
// where they come from; it gives no tax advice – every text describes, none recommends.
import { createTranslator, defineMessages } from '../../i18n/index.ts';

export const reportMessages = defineMessages({
  // navigation and commands
  navTitle: 'Auswertungen',
  euerTitle: 'EÜR',
  euerTitleYear: 'EÜR {year}',
  elsterTitle: 'ELSTER-Hilfe',
  elsterTitleYear: 'ELSTER-Hilfe {year}',
  yearEndTitle: 'Jahresabschluss',
  yearEndTitleYear: 'Jahresabschluss {year}',
  toEuerCommand: 'Zur EÜR',
  toElsterCommand: 'Zur ELSTER-Hilfe',
  toYearEndCommand: 'Zum Jahresabschluss',

  // period
  yearLabel: 'Jahr',
  periodLabel: 'Zeitraum',
  periodYear: 'Jahr',
  periodQuarter: 'Quartal',
  periodMonth: 'Monat',
  quarterLabel: 'Quartal',
  monthLabel: 'Monat',
  quarterOption: '{quarter}. Quartal',
  periodRange: '{from} – {to}',

  // EÜR (SCR-50)
  sectionIncome: 'Betriebseinnahmen',
  sectionExpense: 'Betriebsausgaben',
  sectionResult: 'Gewinnermittlung',
  sectionPrivate: 'Entnahmen und Einlagen',
  colLine: 'Zeile',
  colCode: 'Kz',
  colLabel: 'Bezeichnung',
  colBookings: 'Buchungen',
  colAmount: 'Betrag',
  onlyWithValue: 'Nur Zeilen mit Betrag – Entnahmen und Einlagen stehen immer da.',
  nothingInSection: 'Keine Beträge in diesem Zeitraum.',
  nonDeductible: 'davon nicht abziehbar {amount}',
  profit: 'Gewinn',
  loss: 'Verlust',
  income: 'Einnahmen',
  expense: 'Ausgaben',
  turnover: 'Gesamtumsatz nach § 19 UStG',
  turnoverSub: 'Zahlungen auf Rechnungen im Inland – nicht dasselbe wie die Betriebseinnahmen',
  unverifiedTitle: 'Zeilennummern vor der Abgabe mit dem amtlichen Vordruck vergleichen',
  unverifiedText:
    'Die Zeilen dieses Jahres sind in BillJack noch nicht mit dem amtlichen Vordruck abgeglichen.',
  fallbackText:
    'Für {year} gibt es noch keinen Vordruck in BillJack; gezeigt werden die Zeilen von {schemaYear}.',
  unassignedTitle: '{amount} nicht zugeordnet',
  unassignedText: {
    one: '{count} Buchung hat eine Kategorie ohne Zeile im Vordruck dieses Jahres.',
    other: '{count} Buchungen haben eine Kategorie ohne Zeile im Vordruck dieses Jahres.',
  },
  unassignedOpen: 'Ansehen',
  unallocatedTitle: {
    one: '{count} Bankbewegung in diesem Zeitraum ist noch nicht zugeordnet.',
    other: '{count} Bankbewegungen in diesem Zeitraum sind noch nicht zugeordnet.',
  },
  unallocatedText: 'Sie fehlen in der EÜR, bis du sie zuordnest.',
  ignoredIncomeTitle: {
    one: '{count} Geldeingang in diesem Zeitraum ist ignoriert ({amount}).',
    other: '{count} Geldeingänge in diesem Zeitraum sind ignoriert (zusammen {amount}).',
  },
  ignoredIncomeText:
    'Ignorierte Eingänge zählen nicht zur EÜR. Prüfe, ob wirklich keiner davon eine Betriebseinnahme ist.',
  ignoredIncomeOpen: 'Ansehen',
  toBank: 'Zur Bank',
  lockedTitle: 'Abgeschlossen am {date}',
  lockedText:
    'So wurde das Jahr abgeschlossen. Ein abgeschlossenes Jahr lässt sich in BillJack nicht wieder öffnen. Fällt danach ein Fehler auf, der in dieses Jahr gehört, betrifft er diese EÜR und nicht ein späteres Jahr – kläre, ob die abgegebene Erklärung berichtigt werden muss.',
  deadline: 'Abgabefrist ohne Steuerberatung {date}',
  deadlineMoved:
    'Abgabefrist ohne Steuerberatung {date} (der 31.07. fällt auf ein Wochenende oder einen Feiertag)',
  downloadPdf: 'PDF',
  downloadCsv: 'CSV',
  toElster: 'ELSTER-Hilfe',
  toYearEnd: 'Jahresabschluss',
  errorTitle: 'Die EÜR konnte nicht geladen werden.',
  errorText: 'Versuche es in einem Moment erneut.',
  retry: 'Erneut versuchen',
  loading: 'EÜR wird berechnet',

  // drill-down
  entriesTitle: 'Zeile {line} · {label}',
  entriesUnassigned: 'Nicht zugeordnet',
  entriesLabel: 'Buchungen dieser Zeile',
  entriesLoading: 'Buchungen',
  entriesError: 'Die Buchungen konnten nicht geladen werden.',
  entriesEmpty: 'Keine Buchungen.',
  entriesSumLabel: 'Summe',
  colDate: 'Datum',
  colCounterparty: 'Gegenüber',
  colDocument: 'Beleg',
  colCategory: 'Kategorie',
  tenDayRule: '10-Tage-Regel',
  originInvoice: 'Rechnung',
  originCorrection: 'Korrektur',
  originReceipt: 'Beleg',
  originDirect: 'Direkt gebucht',
  originNonCash: 'Ohne Zahlung',
  noDocument: '–',
  close: 'Schließen',

  // ELSTER help (SCR-51)
  elsterLead: 'Öffne in ELSTER die Anlage EÜR {year}.',
  elsterHint:
    'Übertrage Zeile für Zeile. Die Werte stehen mit Komma, ohne Tausenderpunkt und ohne € da.',
  elsterHead: 'Kopfangaben',
  elsterIncomeType: 'Einkunftsart',
  incomeTypeFreelance: 'Selbständige Arbeit',
  incomeTypeTrade: 'Gewerbebetrieb',
  incomeTypeUnknown: 'Nicht hinterlegt',
  elsterRows: 'Zeilen zum Übertragen',
  elsterProgress: '{done} von {total} Zeilen übertragen',
  elsterCopy: 'Wert von Zeile {line} kopieren',
  elsterCopied: 'Kopiert',
  copyColumn: 'Kopieren',
  elsterDone: 'Zeile {line} übertragen',
  elsterControl: 'Kontrollsummen',
  elsterControlText:
    'ELSTER rechnet diese Summen selbst. Stimmen sie überein, ist alles übertragen.',
  elsterEmpty: 'In diesem Jahr gibt es keine Werte zum Übertragen.',
  sectionIncomeShort: 'Einnahmen',
  sectionExpenseShort: 'Ausgaben',
  sectionPrivateShort: 'Entnahmen und Einlagen',

  // year-end (SCR-52)
  checkTitle: 'Prüfliste',
  checkOpen: 'Offen',
  checkDone: 'Erledigt',
  checkHint: 'Hinweis',
  check_year_not_over: 'Das Jahr ist zu Ende',
  check_year_not_over_open: 'Das Jahr läuft noch.',
  check_ten_day_window_open: 'Zeitraum der 10-Tage-Regel vorbei',
  check_ten_day_window_open_open:
    'Bis zum 10.01.{next} können wiederkehrende Zahlungen noch zu diesem Jahr gehören (10-Tage-Regel). Abschließen lässt sich das Jahr ab dem 11.01.{next}.',
  check_schema_unverified: 'Zeilen des Vordrucks abgeglichen',
  check_schema_unverified_open:
    'Die Zeilennummern dieses Jahres sind noch nicht mit dem amtlichen Vordruck abgeglichen.',
  check_unallocated_transactions: 'Alle Bankbewegungen zugeordnet',
  check_unallocated_transactions_open: {
    one: '{count} Bankbewegung ist noch nicht zugeordnet.',
    other: '{count} Bankbewegungen sind noch nicht zugeordnet.',
  },
  check_drafts: 'Keine Entwürfe im Jahr',
  check_drafts_open: {
    one: '{count} Entwurf ist auf dieses Jahr datiert.',
    other: '{count} Entwürfe sind auf dieses Jahr datiert.',
  },
  check_unpaid_bank_receipts: 'Offene Belege des Jahres angesehen',
  check_unpaid_bank_receipts_open: {
    one: '{count} Beleg mit Zahlungsweg Bank ist noch nicht bezahlt. Er zählt erst im Jahr der Zahlung – prüfe nur, ob keine Zahlung fehlt.',
    other:
      '{count} Belege mit Zahlungsweg Bank sind noch nicht bezahlt. Sie zählen erst im Jahr der Zahlung – prüfe nur, ob keine Zahlung fehlt.',
  },
  check_unassigned_categories: 'Alle Kategorien haben eine Zeile',
  check_unassigned_categories_open: {
    one: '{count} Buchung hat eine Kategorie ohne Zeile im Vordruck.',
    other: '{count} Buchungen haben eine Kategorie ohne Zeile im Vordruck.',
  },
  check_inconsistencies: 'Offene Beträge stimmen',
  check_inconsistencies_open: {
    one: 'Bei {count} Eintrag passt der offene Betrag nicht zu den Zuordnungen.',
    other: 'Bei {count} Einträgen passt der offene Betrag nicht zu den Zuordnungen.',
  },
  check_year_change_payments: 'Zahlungen um den Jahreswechsel',
  check_year_change_payments_open: {
    one: '{count} Zahlung zwischen 22.12. und 10.01. – sieh nach, ob sie wiederkehrend ist.',
    other: '{count} Zahlungen zwischen 22.12. und 10.01. – sieh nach, ob sie wiederkehrend sind.',
  },
  check_year_change_applied: {
    one: '{count} Zahlung wurde nach der 10-Tage-Regel dem Jahr zugerechnet, zu dem sie gehört.',
    other:
      '{count} Zahlungen wurden nach der 10-Tage-Regel dem Jahr zugerechnet, zu dem sie gehören.',
  },
  check_gifts_without_recipient: 'Geschenke mit Empfänger',
  check_gifts_without_recipient_open: {
    one: 'Bei {count} Geschenk fehlt der Empfänger; die 50-€-Grenze lässt sich so nicht prüfen. Ohne Empfänger zählt es als nicht abziehbar.',
    other:
      'Bei {count} Geschenken fehlt der Empfänger; die 50-€-Grenze lässt sich so nicht prüfen. Ohne Empfänger zählen sie als nicht abziehbar.',
  },
  check_depreciation_pending: 'Abschreibungen gebucht',
  check_depreciation_pending_open: {
    one: 'Für {count} Anlagegut ist die Abschreibung des Jahres noch nicht gebucht.',
    other: 'Für {count} Anlagegüter ist die Abschreibung des Jahres noch nicht gebucht.',
  },
  check_bank_coverage: 'Kontoauszüge lückenlos',
  check_bank_coverage_open: {
    one: 'Bei {count} Zeitraum fehlt möglicherweise ein Kontoauszug. Das ist ein Hinweis, kein Hindernis.',
    other:
      'Bei {count} Zeiträumen fehlt möglicherweise ein Kontoauszug. Das ist ein Hinweis, kein Hindernis.',
  },
  check_asset_refunds: 'Erstattungen auf Anlagegüter',
  check_asset_refunds_open: {
    one: 'Auf den Beleg von {count} Anlagegut kam im Jahr eine Erstattung. BillJack mindert die Anschaffungskosten und die Abschreibung nicht; die Erstattung zählt wie jede andere. Kläre mit deiner Steuerberatung, ob die Abschreibung angepasst werden muss.',
    other:
      'Auf die Belege von {count} Anlagegütern kamen im Jahr Erstattungen. BillJack mindert die Anschaffungskosten und die Abschreibung nicht; die Erstattungen zählen wie jede andere. Kläre mit deiner Steuerberatung, ob die Abschreibung angepasst werden muss.',
  },
  checkAction: 'Ansehen',
  reconTitle: 'Vom Geldfluss zum Gewinn',
  reconText:
    'Alle zugeordneten Zahlungen des Zeitraums – nach dem Tag, an dem sie zählen – und was davon nicht in den Gewinn eingeht. So lässt sich der Gewinn bis zu den Bankbewegungen zurückverfolgen.',
  reconCashFlow: 'Zugeordnete Zahlungen (Saldo)',
  reconWithdrawals: '+ Entnahmen',
  reconDeposits: '− Einlagen',
  reconNeutral: '− Umbuchungen zwischen eigenen Konten',
  reconPrivateUse: '− Privatanteile, privat bezahlt',
  reconUnassigned: '− Buchungen ohne Zeile',
  reconNonCashIncome: '+ Einnahmen ohne Geldfluss (Entnahme von Anlagegütern)',
  reconNonCashExpense: '− Ausgaben ohne Geldfluss (Abschreibung, Restbuchwert)',
  reconNonDeductible: '+ nicht abziehbare Teile (Bewirtung, Geschenke)',
  reconProfit: '= Gewinn oder Verlust',
  figuresTitle: 'Zahlen des Jahres',
  figureLine: 'Zeile {line} · {label}',
  figureWithdrawals: 'Entnahmen',
  figureDeposits: 'Einlagen',
  whatHappensTitle: 'Was beim Abschluss passiert',
  whatHappens1: 'Das Jahr wird gesperrt: keine neue Zuordnung mit einem Datum in diesem Jahr.',
  whatHappens2: 'Die EÜR wird mit allen Buchungen gespeichert, als PDF und mit Prüfsumme.',
  whatHappens3:
    'Ein abgeschlossenes Jahr lässt sich nicht wieder öffnen. Eine Zahlung gehört in das Jahr, in dem sie geflossen ist: Fällt danach ein Fehler in diesem Jahr auf, betrifft er die EÜR dieses Jahres – kläre dann, ob die abgegebene Erklärung berichtigt werden muss.',
  closeAction: 'Jahr {year} abschließen',
  closeOwnerOnly: 'Nur die Inhaberin oder der Inhaber des Arbeitsbereichs schließt ein Jahr ab.',
  closeBlocked: 'Erst wenn alle Punkte erledigt sind, lässt sich das Jahr abschließen.',
  closeDialogTitle: '{year} abschließen?',
  closeDialogText:
    'Danach nimmt das Jahr keine Zuordnung mehr an, und die EÜR bleibt so, wie sie jetzt ist.',
  closeConfirmLabel: 'Tippe zur Bestätigung {year}',
  closeConfirmMismatch: 'Tippe genau {year}.',
  closeConfirm: 'Abschließen',
  closedTitle: '{year} ist abgeschlossen',
  closedText: 'Abgeschlossen am {date}. Die gespeicherte EÜR ist unveränderlich.',
  snapshotPdf: 'Gespeicherte EÜR (PDF)',
  closeErrorBlockers: 'Das Jahr lässt sich noch nicht abschließen:',
  closeErrorClosed: 'Das Jahr ist bereits abgeschlossen.',
  closeErrorPdf: 'Das PDF konnte nicht erstellt werden. Es wurde nichts gesperrt.',
  closeErrorOther: 'Das hat nicht geklappt. Versuche es erneut.',
  closedToast: '{year} ist abgeschlossen.',
  yearEndError: 'Die Prüfliste konnte nicht geladen werden.',
});

export const reportText = createTranslator(reportMessages);
