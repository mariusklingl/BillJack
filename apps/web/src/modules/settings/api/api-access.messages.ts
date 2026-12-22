// Texts of "API und Integrationen" (7.2). German, Du-form, no exclamation marks.
import type { TokenScope, WebhookFailureKind, WebhookTargetRejection } from '@billjack/contracts';
import { createTranslator, defineMessages } from '../../../i18n/index.ts';

export const apiAccessMessages = defineMessages({
  title: 'API und Integrationen',
  lead: 'Verbinde BillJack mit eigenen Skripten, Automationen und KI-Assistenten. Jeder Zugang hat genau die Rechte, die du ihm gibst – und nie mehr als deine Rolle.',
  loading: 'Zugänge werden geladen',

  tokensTitle: 'API-Tokens',
  tokensText:
    'Ein Token ist ein Schlüssel für die API und den MCP-Server. Es gehört zu dir und diesem Arbeitsbereich und wird nur einmal angezeigt.',
  tokensEmpty: 'Noch keine Tokens',
  tokensEmptyText: 'Erstelle ein Token, um die API oder einen KI-Assistenten zu verbinden.',
  createToken: 'Token erstellen',
  colName: 'Name',
  colScopes: 'Rechte',
  colOwner: 'Von',
  colExpires: 'Läuft ab',
  colLastUsed: 'Zuletzt genutzt',
  colStatus: 'Status',
  never: 'Nie',
  statusActive: 'Aktiv',
  statusExpired: 'Abgelaufen',
  statusRevoked: 'Widerrufen',
  revoke: 'Widerrufen',
  revokeLabel: 'Token {name} widerrufen',
  revokeTitle: 'Token widerrufen?',
  revokeText:
    '„{name}“ funktioniert danach sofort nicht mehr. Das lässt sich nicht rückgängig machen.',
  revoked: 'Token widerrufen',
  cancel: 'Abbrechen',

  createTitle: 'Token erstellen',
  createText:
    'Gib dem Token einen Namen, an dem du es später erkennst, und nur die Rechte, die es braucht.',
  fieldName: 'Name',
  fieldNameHint: 'Zum Beispiel „Buchhaltungs-Skript“ oder „Claude“.',
  fieldScopes: 'Rechte',
  fieldExpires: 'Gültig für',
  days30: '30 Tage',
  days90: '90 Tage',
  days180: '180 Tage',
  days365: '1 Jahr',
  nameRequired: 'Gib einen Namen ein.',
  scopesRequired: 'Wähle mindestens ein Recht.',
  scopeNotAllowed: 'Deine Rolle erlaubt diese Rechte nicht: {scopes}.',
  tokenLimit: 'Du hast schon 20 aktive Tokens. Widerrufe zuerst eines.',
  create: 'Erstellen',
  createdTitle: 'Dein neues Token',
  createdText:
    'Kopiere es jetzt und bewahre es sicher auf. BillJack zeigt es nie wieder an – wer es hat, handelt mit deinen Rechten.',
  tokenBox: 'Token',
  copy: 'Kopieren',
  copied: 'Kopiert',
  copyFailed: 'Kopieren hat nicht geklappt. Markiere das Token und kopiere es von Hand.',
  done: 'Fertig',

  scopeRead: 'Lesen',
  scopeReadHint: 'Kontakte, Rechnungen, Belege, Bank und offene Posten ansehen.',
  scopeDraft: 'Entwürfe',
  scopeDraftHint: 'Kontakte, Produkte und Entwürfe anlegen und ändern.',
  scopeFinalize: 'Festschreiben',
  scopeFinalizeHint: 'Rechnungen und Belege festschreiben und stornieren – endgültig.',
  scopeSend: 'Versenden',
  scopeSendHint: 'Rechnungen per E-Mail an Kunden senden.',
  scopeBank: 'Bank',
  scopeBankHint: 'Konten anlegen, Umsätze importieren und bearbeiten.',

  webhooksTitle: 'Webhooks',
  webhooksText:
    'BillJack meldet Ereignisse an eine Adresse deiner Wahl, signiert mit einem Geheimnis. Nur öffentliche https-Adressen.',
  webhooksEmpty: 'Noch keine Webhooks',
  webhooksEmptyText:
    'Lege einen Webhook an, um z. B. bei jeder bezahlten Rechnung benachrichtigt zu werden.',
  createWebhook: 'Webhook anlegen',
  colTarget: 'Ziel',
  colEvents: 'Ereignisse',
  colLastSuccess: 'Zuletzt zugestellt',
  eventCount: { one: '{count} Ereignis', other: '{count} Ereignisse' },
  hookActive: 'Aktiv',
  hookPaused: 'Pausiert',
  hookPausedFailures: 'Pausiert nach {count} Fehlversuchen',
  pausedTitle: 'Ein Webhook ist pausiert',
  pausedText:
    'Nach 20 Fehlversuchen in Folge sendet BillJack nichts mehr. Prüfe das Ziel, sende eine Testnachricht und setze ihn dann fort.',
  actionTest: 'Testen',
  actionPause: 'Pausieren',
  actionResume: 'Fortsetzen',
  actionLog: 'Protokoll',
  actionDelete: 'Löschen',
  actionDeleteMenu: 'Löschen …',
  actionRotateMenu: 'Geheimnis erneuern …',
  actionsLabel: 'Aktionen für {url}',
  tested: 'Testnachricht ist unterwegs',
  paused: 'Webhook pausiert',
  resumed: 'Webhook fortgesetzt',
  deleted: 'Webhook gelöscht',
  deleteTitle: 'Webhook löschen?',
  deleteText: 'An {url} wird nichts mehr gesendet. Das Protokoll bleibt erhalten.',
  rotateTitle: 'Geheimnis erneuern?',
  rotateText:
    'Das alte Geheimnis gilt sofort nicht mehr. Trage das neue bei deinem Empfänger ein, sonst lehnt er die Nachrichten ab.',
  rotate: 'Erneuern',

  webhookTitle: 'Webhook anlegen',
  fieldUrl: 'Ziel-Adresse',
  fieldUrlHint: 'https://… – eine öffentlich erreichbare Adresse.',
  fieldDescription: 'Beschreibung',
  fieldEvents: 'Ereignisse',
  urlInvalid: 'Gib eine vollständige https-Adresse ein.',
  eventsRequired: 'Wähle mindestens ein Ereignis.',
  targetNotHttps: 'Nur https-Adressen sind erlaubt.',
  targetPrivate: 'Diese Adresse zeigt ins interne Netz. Nur öffentliche Adressen sind erlaubt.',
  targetNotFound: 'Diese Adresse ist nicht erreichbar: Der Name ist unbekannt.',
  targetPort:
    'Dieser Port ist nicht erlaubt. Nimm 443 (Standard für https) oder einen Port ab 1024.',
  webhookLimit: 'Es gibt schon 10 Webhooks. Lösche zuerst einen.',
  secretTitle: 'Signatur-Geheimnis',
  secretText:
    'Damit prüft dein Empfänger, dass eine Nachricht von BillJack kommt (Kopfzeile X-BillJack-Signature). Es wird nur jetzt angezeigt.',
  groupContacts: 'Kontakte',
  groupProducts: 'Produkte',
  groupInvoices: 'Rechnungen',
  groupCorrections: 'Korrekturen',
  groupReceipts: 'Belege',
  groupBank: 'Bank',

  logTitle: 'Zustellprotokoll',
  logEmpty: 'Noch nichts gesendet',
  logLoading: 'Protokoll wird geladen',
  colEvent: 'Ereignis',
  colAttempts: 'Versuche',
  colResult: 'Ergebnis',
  colTime: 'Zeit',
  deliverySucceeded: 'Zugestellt',
  deliveryPending: 'Wartet',
  deliveryFailed: 'Fehlgeschlagen',
  failTargetRejected: 'Ziel abgelehnt',
  failHostNotFound: 'Name unbekannt',
  failConnection: 'Keine Verbindung',
  failTls: 'TLS-Fehler',
  failTimeout: 'Zeitüberschreitung',
  failRedirect: 'Weiterleitung (wird nicht verfolgt)',
  failStatus: 'Antwort {status}',
  failPaused: 'Webhook pausiert',

  mcpTitle: 'MCP verbinden',
  mcpText:
    'Mit dem MCP-Server arbeiten KI-Assistenten wie Claude direkt mit deinen Kontakten, Rechnungen und Belegen – mit genau den Rechten des Tokens.',
  mcpStep1: 'Erstelle oben ein Token. Für einen Assistenten, der nur liest, reicht „Lesen“.',
  mcpStep2:
    'Trage diese Konfiguration in deinem MCP-Client ein und ersetze den Platzhalter durch dein Token.',
  mcpStep3:
    'Festschreiben kann ein Assistent nur mit dem Recht „Festschreiben“ – und es lässt sich nicht rückgängig machen.',
  mcpConfig: 'Konfiguration',
  mcpPlaceholder: 'DEIN_TOKEN',
  apiText: 'Die Beschreibung aller Endpunkte für Tokens steht als OpenAPI-Dokument bereit:',
});

export type ApiAccessMessageKey = keyof typeof apiAccessMessages;
export const apiAccessText = createTranslator(apiAccessMessages);

const SCOPE_LABELS: Record<TokenScope, [ApiAccessMessageKey, ApiAccessMessageKey]> = {
  read: ['scopeRead', 'scopeReadHint'],
  draft: ['scopeDraft', 'scopeDraftHint'],
  finalize: ['scopeFinalize', 'scopeFinalizeHint'],
  send: ['scopeSend', 'scopeSendHint'],
  bank: ['scopeBank', 'scopeBankHint'],
};

export const scopeText = (scope: TokenScope): string => apiAccessText(SCOPE_LABELS[scope][0]);
export const scopeHint = (scope: TokenScope): string => apiAccessText(SCOPE_LABELS[scope][1]);

export function failureText(kind: WebhookFailureKind, status: number | null): string {
  switch (kind) {
    case 'target_rejected':
      return apiAccessText('failTargetRejected');
    case 'host_not_found':
      return apiAccessText('failHostNotFound');
    case 'connection_failed':
      return apiAccessText('failConnection');
    case 'tls_failed':
      return apiAccessText('failTls');
    case 'timeout':
      return apiAccessText('failTimeout');
    case 'redirect':
      return apiAccessText('failRedirect');
    case 'http_status':
      return apiAccessText('failStatus', { status: String(status ?? '–') });
    case 'webhook_paused':
      return apiAccessText('failPaused');
  }
}

export function targetRejectionText(reason: WebhookTargetRejection): string {
  switch (reason) {
    case 'not_https':
      return apiAccessText('targetNotHttps');
    case 'private_address':
      return apiAccessText('targetPrivate');
    case 'host_not_found':
      return apiAccessText('targetNotFound');
    case 'port_not_allowed':
      return apiAccessText('targetPort');
  }
}
