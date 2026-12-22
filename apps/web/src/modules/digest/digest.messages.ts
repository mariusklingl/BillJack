// Texts of the weekly brief. German, Du-form, no exclamation marks.
import { createTranslator, defineMessages } from '../../i18n/index.ts';

export const digestMessages = defineMessages({
  navLabel: 'Benachrichtigungen',
  toPageCommand: 'Zu den Benachrichtigungen',
  commandKeywords: 'wochenbrief mail e-mail benachrichtigung profil',
  title: 'Benachrichtigungen',
  lead: 'Profil › Benachrichtigungen: Was BillJack dir per E-Mail schickt, damit du die App nicht jeden Tag öffnen musst.',
  loading: 'Benachrichtigungen werden geladen',
  loadFailed: 'Die Einstellung konnte nicht geladen werden',
  loadFailedText: 'Prüfe deine Verbindung und versuche es noch einmal.',
  retry: 'Erneut versuchen',

  noMailTitle: 'Auf diesem Server ist kein Mailversand eingerichtet',
  noMailText:
    'Solange die Instanz keine E-Mails verschicken kann, lässt sich der Wochenbrief nicht einschalten. Die Verwaltung der Instanz richtet den Mailversand ein.',

  cardTitle: 'Wochenbrief',
  cardLead:
    'Eine E-Mail mit dem, was in deiner Arbeitsliste steht – nichts anderes. Sie geht nur an deine Anmelde-Adresse und verlinkt auf BillJack; zum Öffnen musst du dich wie immer anmelden.',
  enabled: 'Wochenbrief per E-Mail',
  enabledHint: 'Standardmäßig aus. Du bekommst die Mail nur für diesen Arbeitsbereich.',
  cadence: 'Rhythmus',
  cadenceWeekly: 'Wöchentlich',
  cadenceMonthly: 'Monatlich (am ersten Werktag)',
  weekday: 'Wochentag',
  weekday1: 'Montag',
  weekday2: 'Dienstag',
  weekday3: 'Mittwoch',
  weekday4: 'Donnerstag',
  weekday5: 'Freitag',
  weekday6: 'Samstag',
  weekday7: 'Sonntag',
  withAmounts: 'Mit Titeln der Einträge',
  withAmountsHint:
    'Aus: Die Mail nennt nur Anzahlen und Fristen („3 überfällige Rechnungen“). An: Sie nennt die Einträge so, wie sie in der Arbeitsliste stehen – mit Rechnungsnummern und Beträgen, soweit dort sichtbar.',
  sendEmpty: 'Auch melden, wenn nichts zu tun ist',
  sendEmptyHint: 'Aus: Ist nichts offen, bekommst du keine Mail.',
  save: 'Speichern',
  saved: 'Einstellung gespeichert',
  saveFailed: 'Die Einstellung konnte nicht gespeichert werden',
  saveFailedText: 'Versuche es noch einmal.',
  mailUnavailable: 'Mailversand ist auf diesem Server nicht eingerichtet',

  probe: 'Probe-Mail an mich senden',
  probeQueued: 'Probe-Mail unterwegs',
  probeQueuedText: 'Sie kommt in wenigen Minuten bei deiner Anmelde-Adresse an.',
  probeTooSoon: 'Bitte warte einen Moment',
  probeTooSoonText: 'Eine Probe-Mail gibt es höchstens einmal pro Minute.',
  probeWait:
    'Eine Probe-Mail gibt es höchstens einmal pro Minute – versuche es in {seconds} Sekunden wieder.',
  probeFailed: 'Die Probe-Mail konnte nicht angefordert werden',

  lastRun: 'Letzter Brief',
  lastRunSent: '{period} – gesendet am {when}',
  lastRunSkipped: '{period} – nichts zu tun, keine Mail',
  lastRunFailed: '{period} – nicht gesendet am {when}',
  failedTitle: 'Der letzte Wochenbrief konnte nicht gesendet werden',
  failedMailUnavailable: 'Auf diesem Server ist kein Mailversand eingerichtet.',
  failedDelivery:
    'Der Mailserver hat die Nachricht nicht angenommen. BillJack versucht es an den nächsten Tagen noch einmal.',
  periodWeek: 'Woche {week}/{year}',
  periodMonth: 'Monat {month}/{year}',
});

export const digestText = createTranslator(digestMessages);
