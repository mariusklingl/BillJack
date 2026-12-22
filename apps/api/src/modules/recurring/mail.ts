// The mail of the stage "finalize and send" (R-ABO-03, R-ABO-04): the template's own text, else
// the default mail template of the workspace, with its placeholders replaced as plain text.
// The recipient is the billing e-mail of the invoice's contact, read right before sending –
// never an address typed into the template (docs/security.md §6).
import type { Invoice, PlaceholderKey, RecurringMail } from '@billjack/contracts';
import { formatMoney, germanDate, resolvePlaceholders, servicePeriodText } from '@billjack/domain';
import { oneLine, type Ctx } from '../../kernel/index.ts';
import { getBillingRecipient } from '../contacts/public.ts';
import { getTextTemplate } from '../settings/public.ts';

/** Used only when the workspace has no default mail template (not after seeding). */
const FALLBACK: RecurringMail = {
  subject: 'Rechnung {{document.number}} von {{company.name}}',
  body: '{{contact.greeting}},\n\nanbei die Rechnung {{document.number}} über {{document.total}}.\n\nViele Grüße\n{{company.owner}}',
};

// CONTRACT-GAP(delivery): `delivery/public.ts` offers no "compose" for a document, so the values
// of the placeholders of a finalized invoice are built here the way the send dialog builds them.
function placeholderValues(
  invoice: Invoice,
  greeting: string,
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
  };
}

export interface AutomaticMail {
  /** The billing e-mail of the contact, lower case. */
  readonly to: string;
  readonly subject: string;
  readonly body: string;
}

/**
 * The mail for a finalized invoice of a template; `null` when the contact has no billing e-mail
 * (any more) – then nothing is sent (R-ABO-04).
 */
export async function automaticMail(
  ctx: Ctx,
  invoice: Invoice,
  own: RecurringMail | null,
): Promise<AutomaticMail | null> {
  if (invoice.contactId === null) return null;
  const recipient = await getBillingRecipient(ctx, invoice.contactId);
  const email = recipient.email?.trim().toLowerCase() ?? '';
  if (email === '') return null;
  const template =
    own ??
    (await (async () => {
      const standard = await getTextTemplate(ctx, 'mail_invoice');
      return standard?.subject ? { subject: standard.subject, body: standard.body } : FALLBACK;
    })());
  const values = placeholderValues(invoice, recipient.greeting);
  return {
    to: email,
    subject: oneLine(resolvePlaceholders(template.subject, values).text).slice(0, 200),
    body: resolvePlaceholders(template.body, values).text,
  };
}
