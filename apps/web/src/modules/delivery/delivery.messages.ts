// Texts of the delivery module (3.2): the send dialog, the delivery log and the reasons a mail
// did not go out. German, Du-form, no exclamation marks.
import type { MailFailureKind } from '@billjack/contracts';
import { createTranslator, defineMessages } from '../../i18n/index.ts';

export const deliveryMessages = defineMessages({
  // send dialog (MAIL-02)
  dialogTitle: 'Per E-Mail senden',
  dialogDescription:
    'Prüfe Empfänger, Betreff und Text. Angehängt wird genau das festgeschriebene PDF.',
  loading: 'E-Mail wird vorbereitet',
  loadFailed: 'Die E-Mail konnte nicht vorbereitet werden.',
  loadFailedText: 'Prüfe deine Verbindung und versuche es erneut.',
  retry: 'Erneut versuchen',
  from: 'Von',
  to: 'An',
  cc: 'Cc',
  bcc: 'Bcc',
  recipientsHint: 'Mehrere Adressen mit Komma trennen. Höchstens {max} Empfänger insgesamt.',
  toMissing: 'Für diesen Kontakt ist keine Rechnungs-E-Mail hinterlegt. Trage eine Adresse ein.',
  subject: 'Betreff',
  body: 'Text',
  bodyHint: 'Reiner Text, so wie er beim Empfänger ankommt.',
  attachment: 'Anhang',
  attachmentLine: '{name} · {size}',
  missingPlaceholders: 'Für diese Platzhalter fehlt ein Wert, sie bleiben leer: {names}',
  send: 'Senden',
  sending: 'Wird gesendet',
  queued: 'E-Mail wird gesendet',
  queuedText: 'Den Stand siehst du im Versandprotokoll.',
  blockedNoAccount: 'Es ist noch kein Postfach eingerichtet.',
  blockedNotVerified: 'Das Postfach ist noch nicht getestet.',
  blockedNotFinalized: 'Nur festgeschriebene Dokumente lassen sich senden.',
  blockedSetUp: 'Postfach einrichten',
  blockedAskOwner: 'Das Postfach richtet ein, wer den Arbeitsbereich verwaltet.',
  addressInvalid: 'Das ist keine gültige E-Mail-Adresse: {address}',
  addressTwice: 'Jede Adresse darf nur einmal vorkommen.',
  tooMany: 'Höchstens {max} Empfänger insgesamt.',
  toRequired: 'Gib mindestens eine Adresse ein.',
  subjectRequired: 'Gib einen Betreff ein.',
  sendFailed: 'Die E-Mail konnte nicht in den Versand gegeben werden.',
  errorNoAccount: 'Es ist kein Postfach eingerichtet. Richte es in den Einstellungen ein.',
  errorNotVerified: 'Das Postfach ist nicht getestet. Teste es in den Einstellungen.',
  errorNotFinalized: 'Das Dokument ist nicht festgeschrieben.',
  errorPending: 'Diese E-Mail ist noch unterwegs. Warte, bis sie gesendet oder gescheitert ist.',

  // delivery log (MAIL-04)
  logTitle: 'Versand',
  logLoading: 'Versandprotokoll wird geladen',
  logFailed: 'Das Versandprotokoll konnte nicht geladen werden.',
  logEmpty: 'Noch nicht per E-Mail gesendet',
  logEmptyText: 'Jede gesendete E-Mail steht hier – mit Empfängern, Zeitpunkt und Anhang.',
  statusQueued: 'In Zustellung',
  statusSent: 'Gesendet',
  statusFailed: 'Fehlgeschlagen',
  sentAt: 'Gesendet {date}',
  failedAt: 'Gescheitert {date}',
  queuedAt: 'Erstellt {date}',
  nextAttempt: 'Nächster Versuch {date}',
  attempts: { one: '{count} Versuch', other: '{count} Versuche' },
  by: 'von {name}',
  toLine: 'An: {list}',
  ccLine: 'Cc: {list}',
  bccLine: 'Bcc: {list}',
  archiveStored: 'Kopie im Postfach abgelegt',
  archiveFailed: 'Kopie konnte nicht im Postfach abgelegt werden',
  resendOf: 'Erneuter Versand',
  resend: 'Erneut senden',
  resendLabel: 'E-Mail „{subject}“ erneut senden',
  resent: 'E-Mail wird erneut gesendet',
  serverAnswer: 'Antwort des Servers: {detail}',

  // reasons (MAIL_FAILURE_KINDS)
  failureHostNotFound: 'Den Server gibt es unter diesem Namen nicht. Prüfe die Adresse.',
  failureHostNotAllowed:
    'Dieser Server liegt in einem internen Netz und darf nicht verwendet werden.',
  failurePortNotAllowed: 'Dieser Port ist nicht erlaubt. Verwende 465, 587 oder 993.',
  failureInsecure:
    'Der Server bietet keine verschlüsselte Verbindung an. Wähle TLS oder STARTTLS und prüfe den Port.',
  failureTimeout: 'Der Server hat nicht rechtzeitig geantwortet.',
  failureConnection: 'Der Server war nicht erreichbar.',
  failureTls: 'Die verschlüsselte Verbindung kam nicht zustande. Das Zertifikat passt nicht.',
  failureAuth: 'Benutzername oder Passwort stimmen nicht.',
  failureRecipient: 'Der Server hat einen Empfänger abgelehnt.',
  failureMessage: 'Der Server hat die E-Mail abgelehnt.',
  failureFolder: 'Den Ordner für gesendete E-Mails gibt es nicht oder er ist nicht beschreibbar.',
  failureSecret: 'Das gespeicherte Passwort lässt sich nicht mehr lesen. Gib es erneut ein.',
  failureAttachment: 'Das gespeicherte PDF stimmt nicht mehr mit seinem Fingerabdruck überein.',
  failureNotAvailable: 'Das Postfach oder das Dokument gibt es nicht mehr.',
  failureUnknown: 'Etwas ist schiefgegangen.',
});

export type DeliveryMessageKey = keyof typeof deliveryMessages;

export const deliveryText = createTranslator(deliveryMessages);

const FAILURE_TEXT = {
  host_not_found: 'failureHostNotFound',
  host_not_allowed: 'failureHostNotAllowed',
  port_not_allowed: 'failurePortNotAllowed',
  insecure_connection: 'failureInsecure',
  timeout: 'failureTimeout',
  connection_failed: 'failureConnection',
  tls_failed: 'failureTls',
  auth_failed: 'failureAuth',
  recipient_rejected: 'failureRecipient',
  message_rejected: 'failureMessage',
  folder_failed: 'failureFolder',
  secret_unreadable: 'failureSecret',
  attachment_changed: 'failureAttachment',
  not_available: 'failureNotAvailable',
  unknown: 'failureUnknown',
} as const satisfies Record<MailFailureKind, DeliveryMessageKey>;

/** The German sentence for a reason a connection or a delivery did not work. */
export function mailFailureText(kind: MailFailureKind): string {
  return deliveryText(FAILURE_TEXT[kind]);
}
