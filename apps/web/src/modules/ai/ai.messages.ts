// Texts of the AI module: the suggestion slot of the receipt editor and the
// German words for the kinds of failure. German, Du-form, no exclamation marks.
import type { AiFailureKind } from '@billjack/contracts';
import { createTranslator, defineMessages } from '../../i18n/index.ts';

export const aiMessages = defineMessages({
  reading: 'Die KI liest den Beleg',
  readingText: 'Der Vorschlag erscheint hier. Du kannst den Beleg währenddessen schon ausfüllen.',
  readButton: 'Mit KI lesen',
  readAgain: 'Erneut lesen',
  readQueued: 'Der Beleg wird gelesen',
  readFailed: 'Die KI konnte den Beleg nicht lesen',
  idleTitle: 'Belegdaten mit KI erkennen',
  idleText:
    'Die KI schlägt Gegenseite, Nummer, Datum, Betrag und Kategorie vor. Übernommen wird erst nach deinem Klick.',
  blockedKey: 'Für die KI fehlt der Schlüssel',
  blockedConsent: 'Die Zustimmung zur Datenübermittlung fehlt',
  blockedLimit: 'Das Monatslimit für KI-Aufrufe ist erreicht',
  blockedTooLarge: 'Die Datei ist zu groß für die KI (höchstens 20 MB)',
  blockedText: 'Das lässt sich unter Einstellungen → KI ändern.',
  untitled: 'Beleg',
  consequence: 'Füllt nur leere Felder des Entwurfs. Festgeschrieben wird nichts.',
  reasonFallback: 'Aus der Datei gelesen.',
  accepted: 'Vorschlag übernommen',
  acceptedText: 'Prüfe die Angaben und schreibe den Beleg fest, wenn alles stimmt.',
  rejected: 'Vorschlag verworfen',
  stale: 'Der Entwurf wurde inzwischen geändert',
  staleText: 'Lade den Beleg neu und versuche es noch einmal.',
  failed: 'Das hat nicht geklappt',
  failedText: 'Versuche es noch einmal.',
  saveFirst: 'Speichere zuerst den Entwurf',
  failureKeyMissing: 'Es ist kein Schlüssel hinterlegt.',
  failureSecretUnreadable:
    'Der gespeicherte Schlüssel lässt sich nicht mehr öffnen. Trage ihn neu ein.',
  failureAuthFailed: 'Der Anbieter hat den Schlüssel abgelehnt.',
  failurePermissionDenied: 'Der Schlüssel darf dieses Modell nicht nutzen.',
  failureModelNotFound: 'Der Anbieter kennt dieses Modell nicht.',
  failureRateLimited: 'Der Anbieter bremst gerade. Versuche es später noch einmal.',
  failureOverloaded: 'Der Anbieter ist gerade überlastet. Versuche es später noch einmal.',
  failureUnavailable: 'Der Anbieter ist gerade nicht erreichbar.',
  failureTimeout: 'Der Anbieter hat nicht rechtzeitig geantwortet.',
  failureHostNotFound: 'Die Adresse des Anbieters wurde nicht gefunden.',
  failureHostNotAllowed: 'Die Adresse zeigt auf ein internes Netz und ist gesperrt.',
  failureResponseTooLarge: 'Die Antwort war zu groß.',
  failureBadRequest: 'Der Anbieter hat die Anfrage abgelehnt.',
  failureRefused: 'Die KI hat die Antwort verweigert.',
  failureTruncated: 'Die Antwort der KI war unvollständig.',
  failureInvalidResponse: 'Die Antwort der KI war nicht brauchbar und wurde verworfen.',
  failureUnknown: 'Unbekannter Fehler.',
});

export type AiMessageKey = keyof typeof aiMessages;

export const aiText = createTranslator(aiMessages);

const FAILURE: Record<AiFailureKind, AiMessageKey> = {
  key_missing: 'failureKeyMissing',
  secret_unreadable: 'failureSecretUnreadable',
  auth_failed: 'failureAuthFailed',
  permission_denied: 'failurePermissionDenied',
  model_not_found: 'failureModelNotFound',
  rate_limited: 'failureRateLimited',
  overloaded: 'failureOverloaded',
  unavailable: 'failureUnavailable',
  timeout: 'failureTimeout',
  host_not_found: 'failureHostNotFound',
  host_not_allowed: 'failureHostNotAllowed',
  response_too_large: 'failureResponseTooLarge',
  bad_request: 'failureBadRequest',
  refused: 'failureRefused',
  truncated: 'failureTruncated',
  invalid_response: 'failureInvalidResponse',
  unknown: 'failureUnknown',
};

/** The German sentence for a kind of failure – never a text of the provider. */
export const aiFailureText = (kind: AiFailureKind): string => aiText(FAILURE[kind]);
