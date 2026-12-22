// Texts of the inbox settings (MAIL-08). German, Du-form, no exclamation marks.
import { createTranslator, defineMessages } from '../../../i18n/index.ts';

export const inboxSettingsMessages = defineMessages({
  title: 'Posteingang',
  lead: 'BillJack liest Rechnungen aus Ordnern deines Postfachs und legt daraus Beleg-Entwürfe an. Es liest nur: keine E-Mail wird gelöscht, verschoben oder als gelesen markiert.',
  loading: 'Posteingang wird geladen',
  imapMissingTitle: 'Erst den IMAP-Zugang einrichten',
  imapMissingText: 'Der Posteingang nutzt den IMAP-Zugang deines Postfachs aus „E-Mail-Versand“.',
  imapMissingLink: 'Zum E-Mail-Versand',
  sectionTitle: 'Abruf',
  sectionDescription:
    'Nur neue E-Mails ab dem ersten Abruf. Übernommen werden PDF, Bilder und E-Rechnungen (XRechnung, ZUGFeRD), höchstens 10 Anhänge je E-Mail.',
  enabled: 'Posteingang abrufen',
  enabledHint: 'Vom Text einer E-Mail speichert BillJack nichts – nur Absender, Betreff und Datum.',
  folders: 'Ordner',
  foldersHint: 'Bis zu 5 Ordner, mit Komma getrennt, zum Beispiel „INBOX, Rechnungen“.',
  foldersRequired: 'Gib mindestens einen Ordner an.',
  foldersTooMany: 'Höchstens 5 Ordner.',
  foldersTwice: 'Jeden Ordner nur einmal.',
  interval: 'Abstand',
  intervalOption: { one: 'Jede Minute', other: 'Alle {count} Minuten' },
  intervalHours: { one: 'Jede Stunde', other: 'Alle {count} Stunden' },
  save: 'Speichern',
  saved: 'Posteingang gespeichert',
  saveFailed: 'Speichern hat nicht geklappt.',
  statusTitle: 'Letzter Abruf',
  statusNever: 'Noch nicht abgerufen',
  statusLast: 'Zuletzt abgerufen · {date}',
  statusSuccess: 'Zuletzt erfolgreich · {date}',
  statusPending: 'Ein Abruf läuft gleich.',
  statusFailed: 'Der letzte Abruf hat nicht geklappt.',
  serverAnswer: 'Antwort des Servers: {detail}',
  fetchNow: 'Jetzt abrufen',
  fetchQueued: 'Abruf gestartet',
  fetchQueuedText: 'Neue Anhänge erscheinen gleich im Eingang.',
  fetchDisabled: 'Schalte den Abruf zuerst ein und speichere.',
  toInbox: 'Zum Eingang',
  senderFilter: 'Absender',
  senderFilterAll: 'Alle',
  senderFilterKnown: 'Nur bekannte Kontakte',
  senderFilterHint:
    '„Nur bekannte Kontakte“ übernimmt nur E-Mails, deren Absenderadresse genau so bei einem Kontakt steht. Das schützt vor Werbung und Massenmails, beweist aber nicht, wer die E-Mail geschickt hat – eine Absenderadresse lässt sich fälschen. Die KI liest Anhänge nur bei bekannten Kontakten von selbst; alles andere liest du bei Bedarf im Entwurf mit „Mit KI lesen“.',
  runFiltered: {
    one: 'Beim letzten Abruf 1 E-Mail eines unbekannten Absenders nicht übernommen.',
    other: 'Beim letzten Abruf {count} E-Mails unbekannter Absender nicht übernommen.',
  },
  runDeferred: {
    one: '1 E-Mail wartet im Postfach: zu viele Anhänge vom selben Absender auf einmal. Sie kommt bei einem der nächsten Abrufe.',
    other:
      '{count} E-Mails warten im Postfach: zu viele Anhänge vom selben Absender auf einmal. Sie kommen nach und nach bei den nächsten Abrufen.',
  },
  filteredTitle: 'Nicht übernommen (unbekannte Absender)',
  filteredDescription:
    'Die zuletzt herausgefilterten E-Mails – nur Domain des Absenders und gekürzter Betreff. Anhänge speichert BillJack davon nicht; im Postfach bleiben die E-Mails unverändert.',
  filteredLabel: 'Herausgefilterte E-Mails',
  filteredLine: '{date} · {domain} · {subject}',
  filteredNoDomain: 'ohne Absender',
  filteredNoSubject: 'ohne Betreff',
});

export const inboxSettingsText = createTranslator(inboxSettingsMessages);
