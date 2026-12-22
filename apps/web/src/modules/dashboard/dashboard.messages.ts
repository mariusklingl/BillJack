// Texts of the dashboard module (Du-form, German): overview (SCR-10), worklist (SCR-04) and
// history (PLT-06). Numbers are shown as the server gives them; no text recommends tax steps.
import { createTranslator, defineMessages } from '../../i18n/index.ts';

export const dashboardMessages = defineMessages({
  // navigation and commands
  navOverview: 'Übersicht',
  navWork: 'Zu erledigen',
  navHistory: 'Verlauf',
  toOverviewCommand: 'Zur Übersicht',
  toWorkCommand: 'Zu erledigen',
  toHistoryCommand: 'Zum Verlauf',

  // overview
  overviewTitle: 'Übersicht',
  overviewSubtitle: 'Stand {date}',
  retry: 'Erneut versuchen',
  errorTitle: 'Die Übersicht konnte nicht geladen werden',
  errorText: 'Versuche es gleich noch einmal.',

  // quick actions (DSH-01)
  quickActions: 'Schnellaktionen',
  newInvoice: 'Neue Rechnung',
  newReceipt: 'Beleg hochladen',
  importBank: 'Kontoauszug importieren',

  // key figures (DSH-02)
  income: 'Einnahmen',
  expense: 'Ausgaben',
  profit: 'Gewinn',
  loss: 'Verlust',
  yearLabel: 'Jahr {year}',
  monthLabel: '{month} {year}',
  figuresFromEuer: 'Wie in der EÜR {year}',

  // chart
  chartTitle: 'Monatsverlauf',
  chartMeta: 'Januar bis Dezember {year}',
  chartEmpty: 'Noch keine Buchungen in {year}',

  // invoices (DSH-03)
  invoicesTitle: 'Rechnungen',
  invoicesOpen: 'Offen',
  invoicesOverdue: 'Überfällig',
  invoicesDrafts: 'Entwürfe',
  invoicesCount: {
    one: '{count} Rechnung',
    other: '{count} Rechnungen',
  },

  // completeness (DSH-06)
  completenessTitle: 'Was noch fehlt',
  transactionsWithout: {
    one: '{count} Zahlung ohne Beleg',
    other: '{count} Zahlungen ohne Beleg',
  },
  receiptsWithout: {
    one: '{count} Beleg ohne Zahlung ({amount} offen)',
    other: '{count} Belege ohne Zahlung ({amount} offen)',
  },
  completenessDone: 'Alle Zahlungen und Belege sind zugeordnet.',

  // accounts and recent payments (DSH-05)
  accountsTitle: 'Konten',
  accountsTotal: 'Zusammen',
  accountsEmpty: 'Noch kein Konto angelegt.',
  recentTitle: 'Letzte Zahlungen',
  recentEmpty: 'Noch keine Zahlungen importiert.',
  recentUnknown: 'Ohne Gegenpartei',
  toBank: 'Alle Zahlungen',

  // recurring (DSH-07)
  upcomingTitle: 'Bald fällige Abo-Rechnungen',
  upcomingMeta: 'in den nächsten {days} Tagen',
  upcomingEmpty: 'Keine Abo-Rechnung in den nächsten {days} Tagen.',
  upcomingUnknown: 'Ohne Empfänger',

  // small-business guard (DSH-04, R-KU-04)
  guardTitle: 'Kleinunternehmergrenze {year}',
  guardMeta: 'Gesamtumsatz nach § 19 UStG: {amount}',
  guardNextYear: 'Grenze für das Folgejahr',
  guardCurrentYear: 'Grenze im laufenden Jahr',
  guardFoundingYear: 'Im Gründungsjahr gilt nur diese Grenze.',
  guardPreviousOver:
    'Der Gesamtumsatz des Vorjahrs lag über 25.000 €. Dann gilt die Kleinunternehmerregelung im laufenden Jahr nicht mehr (§ 19 Abs. 1 UStG). Prüfe deinen Steuerstatus unter Einstellungen → Steuerstatus.',
  guardProjection: 'Hochgerechnet auf das Jahr: {amount}',
  guardLevelOk: 'Unter der Grenze',
  guardLevelNear80: 'Über 80 % der Grenze',
  guardLevelNear95: 'Über 95 % der Grenze',
  guardLevelExceeded: 'Grenze überschritten',
  guardPercent: '{percent} % der Grenze von {limit}',
  guardValueLabel: 'vereinnahmt',

  // worklist (SCR-04)
  workTitle: 'Zu erledigen',
  workPreview: 'Zu erledigen',
  workPreviewMore: 'Alle {count} ansehen',
  workEmptyTitle: 'Nichts zu erledigen',
  workEmptyText: 'Alles ist zugeordnet, versendet und im Plan.',
  workErrorTitle: 'Die Liste konnte nicht geladen werden',
  workDue: 'fällig {date}',
  severityUrgent: 'Dringend',
  severityWarning: 'Bald',
  severityInfo: 'Zur Info',
  workOpen: 'Öffnen',

  // history (PLT-06)
  historyTitle: 'Verlauf',
  historySubtitle:
    'Alles, was in diesem Arbeitsbereich geändert wurde – es wird nie überschrieben.',
  historyEmptyTitle: 'Noch keine Einträge',
  historyEmptyFiltered: 'Keine Einträge für diese Auswahl',
  historyErrorTitle: 'Der Verlauf konnte nicht geladen werden',
  historyFilterType: 'Art',
  historyFilterTypeAll: 'Alle',
  historyFilterRange: 'Zeitraum',
  historyColWhen: 'Zeitpunkt',
  historyColWho: 'Wer',
  historyColWhat: 'Was',
  historyColKind: 'Art',
  historyWhat: 'Einträge',
  historyMore: 'Mehr laden',
  historyVerify: 'Protokoll prüfen',
  historyVerifyNote: 'Rechnet die Prüfsummen aller Einträge nach.',
  historyVerifyOk: {
    one: 'Das Protokoll ist unverändert: {count} Eintrag geprüft, die Kette ist lückenlos.',
    other: 'Das Protokoll ist unverändert: {count} Einträge geprüft, die Kette ist lückenlos.',
  },
  historyVerifyBroken: 'Das Protokoll wurde verändert',
  historyVerifyBrokenBody:
    'Ab Eintrag {seq} stimmen die Prüfsummen nicht mehr. Ein Eintrag wurde nachträglich geändert oder entfernt. Sichere jetzt ein Backup und vergleiche es mit einem älteren Stand.',
  historyVerifyFailed: 'Die Prüfung ist fehlgeschlagen. Versuch es erneut.',
  historyActorUser: 'Mitglied',
  historyActorToken: 'API-Zugang',
  historyActorJob: 'System',
  historyEntityInvoice: 'Rechnung',
  historyEntityReceipt: 'Beleg',
  historyEntityContact: 'Kontakt',
  historyEntityTransaction: 'Zahlung',
  historyEntityProduct: 'Artikel',
  historyEntityCompany: 'Firmendaten',
});

export const dashboardText = createTranslator(dashboardMessages);
