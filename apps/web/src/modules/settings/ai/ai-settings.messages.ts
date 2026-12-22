// Texts of the AI settings. German, Du-form, no exclamation marks.
import { createTranslator, defineMessages } from '../../../i18n/index.ts';

export const aiSettingsMessages = defineMessages({
  title: 'KI-Belegerkennung',
  lead: 'Die KI liest hochgeladene Belege und schlägt die Angaben vor. Übernommen wird nur, was du bestätigst – festgeschrieben wird nie automatisch.',
  loading: 'KI-Einstellungen werden geladen',
  statusNoKey: 'Noch kein Schlüssel hinterlegt',
  statusNoKeyText:
    'Ohne Schlüssel verlässt nichts BillJack. Trage den API-Schlüssel deines Anbieters ein.',
  statusUntested: 'Schlüssel gespeichert, aber noch nicht getestet',
  statusUntestedText: 'Teste die Verbindung, bevor du die Belegerkennung nutzt.',
  statusVerified: 'Verbindung geprüft · {date}',
  statusVerifiedText: 'Die KI ist bereit.',
  keyTitle: 'Schlüssel',
  keyDescription:
    'Der API-Schlüssel deines Anbieters (Anthropic). Er wird verschlüsselt gespeichert und nie wieder angezeigt.',
  keyLabel: 'API-Schlüssel',
  keyStored: 'Hinterlegt: endet auf {last4}. Ein neuer Schlüssel ersetzt ihn.',
  keyNew: 'Wird verschlüsselt gespeichert.',
  keyRequired: 'Gib den Schlüssel ein.',
  keyInvalid: 'Ein Schlüssel hat mindestens 8 Zeichen und keine Leerzeichen.',
  keySave: 'Schlüssel speichern',
  keySaved: 'Schlüssel gespeichert',
  keySavedText: 'Teste jetzt die Verbindung.',
  keyRemove: 'Schlüssel entfernen',
  keyRemoved: 'Schlüssel entfernt',
  keyRemovedText: 'Ab jetzt wird nichts mehr an den Anbieter gesendet.',
  test: 'Verbindung testen',
  testOk: 'Verbindung funktioniert',
  testOkText: 'Die KI ist bereit.',
  testFailed: 'Die Verbindung hat nicht geklappt',
  modelTitle: 'Modell und Adresse',
  modelDescription: 'Welches Modell die Belege liest und wohin die Anfragen gehen.',
  model: 'Modell',
  modelOpus: 'Claude Opus 5.5 – am gründlichsten (empfohlen)',
  modelSonnet: 'Claude Sonnet 5.5 – ausgewogen',
  modelHaiku: 'Claude Haiku 5.5 – schnell und günstig',
  baseUrl: 'Eigene Adresse',
  baseUrlHint:
    'Optional, nur https. Für ein kompatibles Gateway – leer lassen für den Anbieter selbst.',
  baseUrlInvalid: 'Gib eine https-Adresse ohne Zugangsdaten ein.',
  baseUrlRejected: 'Diese Adresse lässt sich nicht nutzen: {text}',
  featuresTitle: 'Funktionen',
  featuresDescription:
    'Jede Funktion wird einzeln eingeschaltet. Ausgeschaltet wird nichts gesendet.',
  receiptExtraction: 'Belege mit KI lesen',
  receiptExtractionHint:
    'Nach dem Hochladen schlägt die KI Gegenseite, Nummer, Datum, Betrag und Kategorie vor.',
  limit: 'Aufrufe pro Monat höchstens',
  limitHint: 'Schützt vor unerwarteten Kosten. 0 sperrt alle Aufrufe.',
  limitInvalid: 'Gib eine ganze Zahl zwischen 0 und 100.000 ein.',
  usage: 'Diesen Monat: {calls} von {limit} Aufrufen',
  save: 'Speichern',
  saved: 'KI-Einstellungen gespeichert',
  consentTitle: 'Daten an den KI-Anbieter senden?',
  consentText:
    'Wenn du zustimmst, sendet BillJack für jede eingeschaltete Funktion Daten an {target}:',
  consentFiles: 'die Datei des Belegs (PDF oder Foto) und seine Richtung,',
  consentCategories: 'die Namen deiner Kategorien.',
  consentNot:
    'Kontakte, andere Belege und Bankdaten werden nicht gesendet. Jeder Aufruf wird ohne Inhalt protokolliert.',
  consentConfirm: 'Zustimmen und speichern',
  consentProvider: 'Anthropic',
  failed: 'Das hat nicht geklappt',
  failedText: 'Versuche es noch einmal.',
});

export type AiSettingsMessageKey = keyof typeof aiSettingsMessages;

export const aiSettingsText = createTranslator(aiSettingsMessages);
