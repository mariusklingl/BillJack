// Texts of the form helpers: validation messages and the German wording of API errors.
// Rules: docs of the design system 10-formulare.md and 22-sprache.md – say what to do, Du-form.
import { createTranslator, defineMessages } from './index.ts';

export const formMessages = defineMessages({
  required: 'Fülle dieses Feld aus.',
  tooLong: 'Kürze die Eingabe.',
  invalidEmail: 'Gib eine gültige E-Mail-Adresse ein, zum Beispiel name@firma.example.',
  invalidCode: 'Gib die 6 Ziffern aus deiner Authenticator-App ein.',
  invalidRecoveryCode: 'Gib einen Wiederherstellungscode ein, zum Beispiel abcde-fghij.',
  passwordTooShort:
    'Zu kurz: mindestens 12 Zeichen. Ein Satz aus mehreren Wörtern ist leicht zu merken.',
  passwordMismatch: 'Die beiden Passwörter sind nicht gleich. Gib es noch einmal ein.',
  invalidField: 'Prüfe diese Angabe.',
  summary: {
    one: '1 Angabe fehlt noch oder ist nicht gültig.',
    other: '{count} Angaben fehlen noch oder sind nicht gültig.',
  },

  // API errors: title (what happened) and text (what to do).
  errInvalidCredentialsTitle: 'E-Mail-Adresse oder Passwort stimmen nicht.',
  errInvalidCredentialsText: 'Prüfe deine Eingabe und versuche es erneut.',
  errInvalidCodeTitle: 'Der Code stimmt nicht oder ist abgelaufen.',
  errInvalidCodeText: 'Gib den aktuellen Code aus deiner App ein – er wechselt alle 30 Sekunden.',
  errRateLimitedTitle: 'Zu viele Versuche – bitte warte {wait}.',
  errRateLimitedText: 'Mit jedem weiteren Fehlversuch wird die Wartezeit länger.',
  errRateLimitedNoTime: 'Zu viele Versuche – bitte warte einen Moment.',
  errPasswordRejectedTitle: 'Dieses Passwort ist nicht erlaubt.',
  errPasswordRejectedText:
    'Es steht in bekannten Datenlecks oder ist zu einfach. Wähle ein anderes, zum Beispiel einen langen Satz.',
  errUnauthenticatedTitle: 'Deine Sitzung ist abgelaufen.',
  errUnauthenticatedText: 'Melde dich neu an.',
  errReauthTitle: 'Bestätige zuerst, dass du es bist.',
  errReauthText: 'Gib dein Passwort und den aktuellen Code ein.',
  errForbiddenTitle: 'Dafür fehlt dir die Berechtigung.',
  errForbiddenText: 'Frage die Inhaberin oder den Inhaber des Arbeitsbereichs.',
  errNotFoundTitle: 'Das gibt es nicht oder nicht mehr.',
  errNotFoundText: 'Lade die Seite neu oder gehe zur Übersicht.',
  errNetworkTitle: 'Keine Verbindung zum Server.',
  errNetworkText: 'Prüfe deine Verbindung und versuche es erneut. Deine Eingaben sind noch da.',
  errAlreadyEnabledTitle: 'Zwei-Faktor ist schon eingerichtet.',
  errAlreadyEnabledText: 'Du kannst dich jetzt anmelden.',
  errGenericTitle: 'Das hat nicht geklappt.',
  errGenericText: 'Versuche es in einem Moment erneut. Deine Eingaben sind noch da.',
  errRequestId: 'Fehlernummer {id}',
});

export const formText = createTranslator(formMessages);
