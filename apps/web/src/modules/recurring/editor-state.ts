// The form of a template: the invoice part is the invoice editor's own form state (so items,
// texts and recipient behave exactly as there), plus schedule, stage and mail. Amounts are never
// calculated here: `@billjack/domain` does.
import type {
  IntervalUnit,
  RecurringAutomation,
  RecurringContent,
  RecurringTemplate,
  ServicePeriodRule,
} from '@billjack/contracts';
import { MONTH_BASED_RULES, RECURRING_MAX_INTERVAL_COUNT } from '@billjack/contracts';
import type { Schedule } from '@billjack/domain';
import {
  emptyItem,
  invoiceContentOf,
  newItemKey,
  percentText,
  quantityText,
  type DiscountDraft,
  type FieldErrors,
  type InvoiceFormState,
} from '../invoices/public.ts';
import type { TemplateBody } from './api.ts';
import { recurringText } from './recurring.messages.ts';

export type RecurringForm = {
  readonly invoice: InvoiceFormState;
  /** As typed. */
  readonly intervalCount: string;
  readonly intervalUnit: IntervalUnit;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly servicePeriodRule: ServicePeriodRule;
  readonly automation: RecurringAutomation;
  readonly ownMail: boolean;
  readonly mailSubject: string;
  readonly mailBody: string;
};

const invoicePart = (
  content: RecurringContent | null,
  contactId: string | null,
): InvoiceFormState => {
  const discount = (value: RecurringContent['totalDiscount']): DiscountDraft =>
    value === null
      ? null
      : value.type === 'percent'
        ? { kind: 'percent', text: percentText(value.basisPoints) }
        : { kind: 'amount', cents: value.cents };
  return {
    contactId,
    recipient: content?.recipient ?? null,
    placeOfSupply: content?.placeOfSupply ?? 'DE',
    // Dates come from the schedule; the invoice editor's fields stay unused.
    invoiceDate: null,
    serviceKind: 'date',
    serviceDate: null,
    servicePeriodStart: null,
    servicePeriodEnd: null,
    paymentTerm:
      content?.paymentTermDays === null || content === null ? '' : String(content.paymentTermDays),
    reference: content?.reference ?? '',
    subject: content?.subject ?? '',
    headerText: content?.headerText ?? 'Leistungszeitraum: {{document.service_period}}',
    footerText: content?.footerText ?? '',
    items: content
      ? content.items.map((item) => ({
          key: newItemKey(),
          productId: item.productId,
          name: item.name,
          description: item.description ?? '',
          quantity: quantityText(item.quantityMilli),
          unit: item.unit ?? '',
          unitPriceCents: item.unitPriceCents,
          discount: discount(item.discount),
        }))
      : [emptyItem()],
    totalDiscount: content ? discount(content.totalDiscount) : null,
  };
};

export function newForm(today: string): RecurringForm {
  return {
    invoice: invoicePart(null, null),
    intervalCount: '1',
    intervalUnit: 'month',
    startDate: today,
    endDate: null,
    servicePeriodRule: 'calendar_month',
    automation: 'draft',
    ownMail: false,
    mailSubject: 'Rechnung {{document.number}} von {{company.name}}',
    mailBody:
      '{{contact.greeting}},\n\nanbei die Rechnung {{document.number}} über {{document.total}}.\n\nViele Grüße\n{{company.owner}}',
  };
}

export function formOfTemplate(template: RecurringTemplate): RecurringForm {
  return {
    invoice: invoicePart(template.content, template.contactId),
    intervalCount: String(template.schedule.intervalCount),
    intervalUnit: template.schedule.intervalUnit,
    startDate: template.schedule.startDate,
    endDate: template.schedule.endDate,
    servicePeriodRule: template.schedule.servicePeriodRule,
    automation: template.automation,
    ownMail: template.mail !== null,
    mailSubject: template.mail?.subject ?? newForm('2000-01-01').mailSubject,
    mailBody: template.mail?.body ?? newForm('2000-01-01').mailBody,
  };
}

/** The schedule when it is readable (for the preview), else `null`. */
export function scheduleOf(form: RecurringForm): Schedule | null {
  const count = /^\d{1,3}$/.test(form.intervalCount.trim()) ? Number(form.intervalCount) : NaN;
  if (!(count >= 1 && count <= RECURRING_MAX_INTERVAL_COUNT)) return null;
  if (form.startDate === null) return null;
  if (form.endDate !== null && form.endDate < form.startDate) return null;
  if (MONTH_BASED_RULES.includes(form.servicePeriodRule)) {
    if (form.intervalUnit !== 'month' && form.intervalUnit !== 'year') return null;
  }
  return {
    intervalCount: count,
    intervalUnit: form.intervalUnit,
    startDate: form.startDate,
    endDate: form.endDate,
    servicePeriodRule: form.servicePeriodRule,
  };
}

/** The request body and the fields that cannot be read yet (paths of the contract). */
export function inputOf(form: RecurringForm): {
  input: TemplateBody | null;
  errors: FieldErrors;
} {
  const { content, errors: invoiceErrors } = invoiceContentOf(form.invoice);
  const errors: Record<string, string> = {};
  for (const [path, message] of Object.entries(invoiceErrors)) {
    errors[`content.${path}`] = message;
  }
  const schedule = scheduleOf(form);
  const countText = form.intervalCount.trim();
  const count = /^\d{1,3}$/.test(countText) ? Number(countText) : 0;
  if (count < 1 || count > RECURRING_MAX_INTERVAL_COUNT) {
    errors['schedule.intervalCount'] = recurringText('intervalInvalid');
  }
  if (form.startDate === null) errors['schedule.startDate'] = recurringText('startMissing');
  if (form.startDate !== null && form.endDate !== null && form.endDate < form.startDate) {
    errors['schedule.endDate'] = recurringText('endBeforeStart');
  }
  if (
    MONTH_BASED_RULES.includes(form.servicePeriodRule) &&
    form.intervalUnit !== 'month' &&
    form.intervalUnit !== 'year'
  ) {
    errors['schedule.servicePeriodRule'] = recurringText('ruleNeedsMonths');
  }
  if (form.invoice.contactId === null) errors['contactId'] = recurringText('contactMissing');
  if (schedule === null || form.invoice.contactId === null || Object.keys(errors).length > 0) {
    return { input: null, errors };
  }
  const {
    contactId: _contactId,
    invoiceDate: _invoiceDate,
    serviceDate: _serviceDate,
    servicePeriodStart: _start,
    servicePeriodEnd: _end,
    ...rest
  } = content;
  return {
    input: {
      contactId: form.invoice.contactId,
      content: rest,
      schedule,
      automation: form.automation,
      mail: form.ownMail ? { subject: form.mailSubject, body: form.mailBody } : null,
    },
    errors,
  };
}
