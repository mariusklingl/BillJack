// Texts of the letterhead page (SET-06, SCR-73). German, Du-form.
import { createTranslator, defineMessages } from '../../i18n/index.ts';

export const layoutMessages = defineMessages({
  title: 'Briefpapier',
  lead: 'So sehen deine Rechnungen als PDF und auf Papier aus.',
  loading: 'Briefpapier wird geladen',
  designTitle: 'Gestaltung',
  designText:
    'Gilt für Rechnungen und Korrekturen. Festgeschriebene Dokumente behalten ihr Aussehen.',
  logoPosition: 'Position des Logos im Briefkopf',
  positionLeft: 'Links',
  positionCenter: 'Mitte',
  positionRight: 'Rechts',
  accent: 'Akzentfarbe',
  accentHint: 'Für Name, Logo und Linien im Briefkopf.',
  font: 'Schrift',
  fontSource: 'Source Sans 3',
  footerTitle: 'Fußzeile',
  footerCompany: 'Firma und Anschrift',
  footerContact: 'Kontakt und Steuernummer',
  footerBank: 'Bankverbindung',
  returnLine: 'Rücksendeangabe über der Anschrift',
  foldMarks: 'Falz- und Lochmarken',
  foldMarksHint: 'Für Fensterumschläge DL nach DIN 5008.',
  paymentTitle: 'Zahlung',
  paymentCode: 'GiroCode auf Rechnungen drucken',
  paymentCodeHint:
    'QR-Code neben dem Gesamtbetrag: Dein Kunde scannt ihn mit der Banking-App, Empfänger, IBAN, Betrag und Rechnungsnummer sind schon ausgefüllt. Gilt für neue Rechnungen und braucht eine Bankverbindung mit gültiger IBAN; im Rechnungseditor schaltest du ihn je Rechnung ab.',
  unsaved: 'Nicht gespeicherte Änderungen',
  discard: 'Verwerfen',
  save: 'Speichern',
  saved: 'Briefpapier gespeichert',
  previewTitle: 'Vorschau',
  previewLabel: 'Vorschau des Briefpapiers',
  previewNote:
    'Vorschau mit Beispieldaten. Änderst du links etwas, ändert sich die Vorschau sofort.',
  previewNotShown: 'In der Vorschau nicht sichtbar: {items}.',
  notShownLogo: 'Dein Logo (die Vorschau zeigt den Firmennamen an seiner Stelle)',
  readOnlyTitle: 'Du kannst das Briefpapier ansehen, aber nicht ändern.',
  readOnlyText: 'Das Briefpapier ändert nur, wer den Arbeitsbereich verwaltet.',
});

export const layoutText = createTranslator(layoutMessages);
