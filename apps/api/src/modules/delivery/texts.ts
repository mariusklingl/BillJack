// The subject and text the send dialog starts with (MAIL-02, MAIL-03): the default mail template
// of the document kind with its placeholders replaced as plain text (docs/security.md §6).
import type { Invoice, PlaceholderKey, TextTemplateKind } from '@billjack/contracts';
import { formatMoney, germanDate, resolvePlaceholders, servicePeriodText } from '@billjack/domain';
import { oneLine } from '../../kernel/index.ts';

/** Used only when the workspace has no default template of the kind (not after seeding). */
export const FALLBACK_TEMPLATES: Readonly<
  Record<'mail_invoice' | 'mail_correction', { subject: string; body: string }>
> = {
  mail_invoice: {
    subject: 'Rechnung {{document.number}} von {{company.name}}',
    body: '{{contact.greeting}},\n\nanbei die Rechnung {{document.number}} über {{document.total}}.\n\nViele Grüße\n{{company.owner}}',
  },
  mail_correction: {
    subject: 'Korrektur zur Rechnung {{correction.invoice_number}}',
    body: '{{contact.greeting}},\n\nanbei die Korrektur {{document.number}} zur Rechnung {{correction.invoice_number}}.\n\nViele Grüße\n{{company.owner}}',
  },
};

/**
 * The mail of an offer. CONTRACT-GAP: the settings have no mail template of
 * offers (`MAIL_TEMPLATE_KINDS`); the dialog starts with this text and the person may change it.
 * The last valid day is put in as text – there is no placeholder for it.
 */
export const OFFER_TEMPLATE = (validUntil: string | null): { subject: string; body: string } => ({
  subject: 'Angebot {{document.number}} von {{company.name}}',
  body: `{{contact.greeting}},\n\nanbei das Angebot {{document.number}} über {{document.total}}${
    validUntil === null ? '' : `. Es gilt bis zum ${validUntil}`
  }.\n\nViele Grüße\n{{company.owner}}`,
});

export const templateKindOf = (
  invoice: Pick<Invoice, 'kind'>,
): Extract<TextTemplateKind, 'mail_invoice' | 'mail_correction'> =>
  invoice.kind === 'correction' ? 'mail_correction' : 'mail_invoice';

/** The values of every placeholder for a finalized document. */
export function placeholderValuesOf(
  invoice: Invoice,
  greeting: string | null,
): Partial<Record<PlaceholderKey, string | null>> {
  return {
    'company.name': invoice.issuer?.name ?? null,
    'company.owner': invoice.issuer?.owner ?? null,
    'contact.greeting': greeting,
    'contact.name': invoice.recipient?.name ?? null,
    'contact.person': invoice.recipient?.contactPerson ?? null,
    'contact.number': invoice.recipient?.number ?? null,
    'document.number': invoice.number,
    'document.date': invoice.invoiceDate === null ? null : germanDate(invoice.invoiceDate),
    'document.subject': invoice.subject,
    'document.total': formatMoney(invoice.grossCents),
    'document.service_period': servicePeriodText(invoice),
    'invoice.due_date': invoice.dueDate === null ? null : germanDate(invoice.dueDate),
    'invoice.payment_term_days':
      invoice.paymentTermDays === null ? null : String(invoice.paymentTermDays),
    'correction.invoice_number': invoice.correction?.invoiceNumber ?? null,
    'correction.invoice_date': invoice.correction
      ? germanDate(invoice.correction.invoiceDate)
      : null,
  };
}

export interface ResolvedTexts {
  readonly subject: string;
  readonly body: string;
  readonly missing: string[];
}

/** Subject as one line (header), body as plain text. */
export function resolveTexts(
  template: { subject: string; body: string },
  values: Partial<Record<PlaceholderKey, string | null>>,
): ResolvedTexts {
  const subject = resolvePlaceholders(template.subject, values);
  const body = resolvePlaceholders(template.body, values);
  return {
    subject: oneLine(subject.text).slice(0, 200),
    body: body.text,
    missing: [...new Set([...subject.missing, ...body.missing])],
  };
}
