// Texts of the text templates page (SET-05, SCR-72). German, Du-form.
import type { PlaceholderKey, TextTemplateKind } from '@billjack/contracts';
import { createTranslator, defineMessages } from '../../i18n/index.ts';

export const templatesMessages = defineMessages({
  title: 'Textvorlagen',
  lead: 'Kopf- und Fußtexte für Dokumente, Texte für E-Mails und der Hinweis für Kleinunternehmer. Platzhalter setzt BillJack beim Schreiben ein.',
  kindSummary: 'Je Art gibt es einen Standard. Neue Dokumente starten mit ihm.',
  create: 'Neue Vorlage',
  createFor: 'Neue Vorlage: {kind}',
  edit: 'Bearbeiten',
  editLabel: 'Vorlage {name} bearbeiten',
  makeDefault: 'Zum Standard machen',
  makeDefaultLabel: 'Vorlage {name} zum Standard machen',
  remove: 'Löschen',
  removeLabel: 'Vorlage {name} löschen',
  default: 'Standard',
  colName: 'Vorlage',
  colText: 'Text',
  colDefault: 'Standard',
  colChanged: 'Geändert',
  emptyKind: 'Noch keine Vorlage dieser Art.',
  loading: 'Textvorlagen werden geladen',
  cannotDeleteDefault: 'Der Standard lässt sich nicht löschen.',
  cannotDeleteDefaultHint: 'Mache zuerst eine andere Vorlage zum Standard.',

  kind_invoice_header: 'Kopftext Rechnung',
  kind_invoice_footer: 'Fußtext Rechnung',
  kind_correction_header: 'Kopftext Korrektur',
  kind_correction_footer: 'Fußtext Korrektur',
  kind_mail_invoice: 'E-Mail: Rechnung senden',
  kind_mail_correction: 'E-Mail: Korrektur senden',
  kind_mail_reminder: 'E-Mail: Zahlungserinnerung',
  kind_small_business_notice: 'Hinweis für Kleinunternehmer',
  kind_consumer_default_notice: 'Hinweis auf Verzug für Privatkunden',
  kindConsumerNoticeLead:
    'Steht im Fußtext neuer Rechnungen an Privatkunden. Ohne ihn tritt bei ihnen Verzug nicht automatisch 30 Tage nach Fälligkeit ein (§ 286 Abs. 3 BGB). Bestehende Entwürfe ändern sich nicht.',
  kindNoticeLead:
    'Steht auf jeder Rechnung nach § 19 UStG. Er muss „§ 19“ oder „Kleinunternehmer“ nennen.',

  editorCreateTitle: 'Vorlage anlegen: {kind}',
  editorEditTitle: 'Vorlage bearbeiten: {kind}',
  fieldName: 'Name',
  fieldNameHint: 'So erkennst du die Vorlage in der Liste.',
  fieldSubject: 'Betreff',
  fieldBody: 'Text',
  save: 'Speichern',
  cancel: 'Abbrechen',
  saved: 'Vorlage gespeichert',
  deleted: 'Vorlage gelöscht',
  defaultSet: 'Standard geändert',
  noticeInvalid: 'Der Hinweis muss „§ 19“ oder „Kleinunternehmer“ enthalten.',
  deleteTitle: 'Vorlage löschen?',
  deleteText: 'Die Vorlage „{name}“ wird gelöscht. Bereits erstellte Dokumente ändern sich nicht.',
  deleteNoticeBlocked: 'Der Hinweis für Kleinunternehmer bleibt bestehen.',

  placeholders: 'Platzhalter',
  placeholdersHint: 'Klicke auf einen Platzhalter, um ihn an der Schreibmarke einzufügen.',
  insertLabel: 'Platzhalter {name} einfügen',
  unknownTitle: 'Unbekannte Platzhalter',
  unknownText:
    'Diese Platzhalter kennt BillJack nicht und lässt sie unverändert im Text stehen: {keys}',
  preview: 'Vorschau mit Beispielwerten',
  previewSubject: 'Betreff',
  previewEmpty: 'Noch kein Text.',
  missingNote: 'Ohne Beispielwert: {keys}',
});

export type TemplatesMessageKey = keyof typeof templatesMessages;
export const templatesText = createTranslator(templatesMessages);

export const kindText = (kind: TextTemplateKind): string => templatesText(`kind_${kind}`);

/** The German names of the placeholders (as the chips show them). */
export const PLACEHOLDER_LABELS = {
  'company.name': 'Firmenname',
  'company.owner': 'Inhaber',
  'contact.greeting': 'Anrede',
  'contact.name': 'Kontaktname',
  'contact.person': 'Ansprechperson',
  'contact.number': 'Kontaktnummer',
  'document.number': 'Dokumentnummer',
  'document.date': 'Datum',
  'document.subject': 'Betreff des Dokuments',
  'document.total': 'Gesamtbetrag',
  'document.service_period': 'Leistungszeitraum',
  'invoice.due_date': 'Fällig am',
  'invoice.payment_term_days': 'Zahlungsziel in Tagen',
  'correction.invoice_number': 'Nummer der Originalrechnung',
  'correction.invoice_date': 'Datum der Originalrechnung',
} as const satisfies Record<PlaceholderKey, string>;

/** Invented example values for the preview – no real data. */
export const PLACEHOLDER_SAMPLES = {
  'company.name': 'Nordlicht Webstudio',
  'company.owner': 'Jana Petersen',
  'contact.greeting': 'Guten Tag Frau Berger',
  'contact.name': 'Berger Feinkost GmbH',
  'contact.person': 'Lena Berger',
  'contact.number': 'K-1001',
  'document.number': 'RE-1001',
  'document.date': '15.03.2027',
  'document.subject': 'Website-Relaunch',
  'document.total': '1.190,00 €',
  'document.service_period': 'März 2027',
  'invoice.due_date': '29.03.2027',
  'invoice.payment_term_days': '14',
  'correction.invoice_number': 'RE-1000',
  'correction.invoice_date': '01.03.2027',
} as const satisfies Record<PlaceholderKey, string>;
