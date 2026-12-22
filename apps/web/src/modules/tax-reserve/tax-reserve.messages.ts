// Texts of the tax reserve. German, Du-form. BillJack computes no tax: every
// text speaks of the "Rücklage nach deinem Satz", never of "deine Steuer". Each text that touches
// taxes is worded so that it states a plan, not a tax assessment.
import { createTranslator, defineMessages } from '../../i18n/index.ts';

export const taxReserveMessages = defineMessages({
  // ── card on the overview ──
  cardTitle: 'Rücklage',
  cardMeta: 'nach deinem Satz von {rate} · {year}',
  target: 'Rücklage nach deinem Satz',
  targetSub: '{rate} von {profit} Gewinn laut EÜR',
  paid: 'Bereits gezahlt',
  paidSub: 'Einkommensteuer / Vorauszahlung (privat)',
  open: 'Offen',
  overpaid: 'Du hast {amount} mehr gezahlt als nach deinem Satz nötig.',
  noCategory:
    'Die Kategorie „Einkommensteuer / Vorauszahlung (privat)“ fehlt in deinen Kategorien. Zahlungen ans Finanzamt werden hier deshalb nicht gezählt.',
  bankBalance: 'Kontostand laut letztem Import',
  bankBalanceAsOf: 'Stand: Import vom {date}',
  bankBalanceNoImport: 'Noch kein Import',
  bankAccounts: { one: '{count} Bankkonto', other: '{count} Bankkonten' },
  reverseCharge: '§ 13b-Steuer {quarter} (nachrichtlich)',
  reverseChargeHint: 'Aus der Auswertung § 13b – nicht in der Rücklage enthalten.',
  prepaymentsTitle: 'Vorauszahlungen {year} laut deinem Bescheid',
  prepaymentQuarter: 'Q{quarter} · fällig am {date}',
  prepaymentPaid: 'bezahlt',
  prepaymentOpen: 'offen',
  noNotice: 'Für {year} hast du noch keinen Bescheid über Vorauszahlungen erfasst.',
  disclaimer: 'Keine Steuerberatung – der Satz kommt von dir.',
  toSettings: 'Satz und Bescheide',

  // ── settings › Steuer ──
  pageTitle: 'Steuer-Rücklage und Vorauszahlungen',
  lead: 'BillJack berechnet nicht deine Steuer. Es zeigt, wie viel nach deinem eigenen Satz zurückgelegt sein sollte, und erinnert an die Vorauszahlungen aus deinem Bescheid.',
  loading: 'Einstellungen werden geladen',
  loadFailed: 'Konnte nicht geladen werden',
  loadFailedText: 'Prüfe deine Verbindung und versuch es noch einmal.',
  retry: 'Erneut versuchen',
  readOnly: 'Nur Eigentümer und Verwalter können das ändern.',
  reserveTitle: 'Rücklage',
  reserveDescription:
    'Die Rücklage ist keine Buchung und ändert nichts an deiner EÜR. Ist sie eingeschaltet, steht sie als Karte auf der Übersicht.',
  switchLabel: 'Rücklage nach deinem Satz zeigen',
  switchHint: 'Standardmäßig aus.',
  rateLabel: 'Dein Rücklage-Satz in %',
  rateHint:
    'Den Satz legst du selbst fest; BillJack schlägt keinen vor und berechnet nicht deine Steuer – frag im Zweifel deine Steuerberatung.',
  rateRequired: 'Gib deinen Satz ein, um die Rücklage einzuschalten.',
  rateInvalid: 'Gib einen Satz zwischen 0 und 100 mit höchstens zwei Nachkommastellen ein.',
  save: 'Speichern',
  saved: 'Gespeichert',
  failed: 'Konnte nicht gespeichert werden',
  failedText: 'Versuch es noch einmal.',
  historyTitle: 'Frühere Einstellungen',
  historyOn: 'Ab {date}: eingeschaltet, Satz {rate}',
  historyOff: 'Ab {date}: ausgeschaltet',
  historyEmpty: 'Noch nichts gespeichert.',
  noticesTitle: 'Bescheide über Vorauszahlungen',
  noticesDescription:
    'Trag die vier Beträge aus deinem Vorauszahlungsbescheid ein. Termine sind der 10.03., 10.06., 10.09. und 10.12.; fällt einer auf einen Samstag, Sonntag oder bundesweiten Feiertag, gilt der nächste Werktag. Ein geänderter Bescheid ist ein neuer Eintrag – es gilt der zuletzt erfasste des Jahres.',
  noticesLabel: 'Erfasste Bescheide',
  noticesEmpty: 'Noch kein Bescheid erfasst',
  noticesEmptyText: 'Erfasse deinen Bescheid, dann erinnert BillJack dich an die Termine.',
  colYear: 'Jahr',
  colQuarter: 'Q{quarter}',
  colTotal: 'Summe',
  colNoticeDate: 'Bescheid vom',
  colState: 'Stand',
  noticeCurrent: 'gilt',
  noticeReplaced: 'ersetzt',
  newNotice: 'Neuer Bescheid',
  newNoticeTitle: 'Neuer Bescheid über Vorauszahlungen',
  yearLabel: 'Jahr',
  yearInvalid: 'Gib ein Jahr zwischen 2020 und 2100 ein.',
  quarterLabel: 'Q{quarter} (fällig am 10.{month}.)',
  amountRequired: 'Gib einen Betrag ein (0 ist erlaubt).',
  noticeDateLabel: 'Datum des Bescheids',
  noticeDateHint: 'Optional.',
  sum: 'Summe: {amount}',
  saveNotice: 'Bescheid speichern',
  noticeSaved: 'Bescheid gespeichert',
  cancel: 'Abbrechen',

  // ── navigation ──
  commandTitle: 'Steuer-Rücklage',
});

export type TaxReserveMessageKey = keyof typeof taxReserveMessages;

export const taxReserveText = createTranslator(taxReserveMessages);
