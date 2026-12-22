// The starting texts of a new workspace (SET-05). Neutral wording without a direct address:
// the greeting comes from the contact (`{{contact.greeting}}`).
import {
  DEFAULT_CONSUMER_DEFAULT_NOTICE,
  DEFAULT_SMALL_BUSINESS_NOTICE,
  type TextTemplateKind,
} from '@billjack/contracts';

export interface DefaultTemplate {
  readonly kind: TextTemplateKind;
  readonly name: string;
  readonly subject: string | null;
  readonly body: string;
}

export const DEFAULT_TEMPLATES: readonly DefaultTemplate[] = [
  {
    kind: 'invoice_header',
    name: 'Standard',
    subject: null,
    body: 'Vielen Dank für den Auftrag. Ich stelle die folgenden Leistungen in Rechnung:',
  },
  {
    kind: 'invoice_footer',
    name: 'Standard',
    subject: null,
    body: 'Zahlbar bis zum {{invoice.due_date}} unter Angabe der Rechnungsnummer {{document.number}}.',
  },
  {
    kind: 'correction_header',
    name: 'Standard',
    subject: null,
    body: 'Hiermit korrigiere ich die Rechnung {{correction.invoice_number}} vom {{correction.invoice_date}}.',
  },
  {
    kind: 'correction_footer',
    name: 'Standard',
    subject: null,
    body: 'Der korrigierte Betrag ersetzt den Betrag der ursprünglichen Rechnung.',
  },
  {
    kind: 'mail_invoice',
    name: 'Standard',
    subject: 'Rechnung {{document.number}} von {{company.name}}',
    body: '{{contact.greeting}},\n\nanbei die Rechnung {{document.number}} über {{document.total}}. Der Betrag ist bis zum {{invoice.due_date}} fällig.\n\nViele Grüße\n{{company.owner}}',
  },
  {
    kind: 'mail_correction',
    name: 'Standard',
    subject: 'Korrektur zur Rechnung {{correction.invoice_number}}',
    body: '{{contact.greeting}},\n\nanbei die Korrektur {{document.number}} zur Rechnung {{correction.invoice_number}} vom {{correction.invoice_date}}.\n\nViele Grüße\n{{company.owner}}',
  },
  {
    kind: 'mail_reminder',
    name: 'Standard',
    subject: 'Zahlungserinnerung zur Rechnung {{document.number}}',
    body: '{{contact.greeting}},\n\nzur Rechnung {{document.number}} über {{document.total}} konnte ich bisher keinen Zahlungseingang feststellen. Sollte der Betrag bereits überwiesen sein, ist diese Nachricht gegenstandslos.\n\nViele Grüße\n{{company.owner}}',
  },
  {
    kind: 'small_business_notice',
    name: 'Standard',
    subject: null,
    body: DEFAULT_SMALL_BUSINESS_NOTICE,
  },
  {
    kind: 'consumer_default_notice',
    name: 'Standard',
    subject: null,
    body: DEFAULT_CONSUMER_DEFAULT_NOTICE,
  },
];
