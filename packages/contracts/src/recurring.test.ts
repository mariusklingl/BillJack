import { describe, expect, it } from 'vitest';
import { RecurringRunCompleted } from './events/recurring.ts';
import {
  recurringScheduleSchema,
  recurringTemplateInputSchema,
  updateRecurringTemplateRequestSchema,
} from './recurring.ts';

const ID = '01939f6e-0000-7000-8000-000000000001';

const schedule = {
  intervalCount: 1,
  intervalUnit: 'month' as const,
  startDate: '2027-01-31',
  endDate: null,
  servicePeriodRule: 'calendar_month' as const,
};

const content = {
  recipient: null,
  placeOfSupply: 'DE' as const,
  paymentTermDays: 14,
  reference: null,
  subject: 'Hosting Plan M',
  headerText: null,
  footerText: null,
  items: [
    {
      productId: null,
      name: 'Hosting Plan M',
      description: null,
      quantityMilli: 1000,
      unit: 'Monat',
      unitPriceCents: 5999,
      discount: null,
    },
  ],
  totalDiscount: null,
};

describe('schedule', () => {
  it('R-ABO-02: month rules need an interval in months or years', () => {
    expect(recurringScheduleSchema.safeParse(schedule).success).toBe(true);
    const weekly = recurringScheduleSchema.safeParse({ ...schedule, intervalUnit: 'week' });
    expect(weekly.success).toBe(false);
    expect(weekly.error?.issues[0]?.path).toEqual(['servicePeriodRule']);
    expect(
      recurringScheduleSchema.safeParse({
        ...schedule,
        intervalUnit: 'week',
        servicePeriodRule: 'run_to_next',
      }).success,
    ).toBe(true);
  });

  it('refuses an end before the start and an interval of zero', () => {
    const early = recurringScheduleSchema.safeParse({ ...schedule, endDate: '2027-01-30' });
    expect(early.error?.issues[0]?.path).toEqual(['endDate']);
    expect(recurringScheduleSchema.safeParse({ ...schedule, intervalCount: 0 }).success).toBe(
      false,
    );
  });
});

describe('template', () => {
  it('R-ABO-03: the stage defaults to "draft", never to sending', () => {
    const parsed = recurringTemplateInputSchema.parse({ contactId: ID, content, schedule });
    expect(parsed.automation).toBe('draft');
    expect(parsed.mail).toBeNull();
  });

  it('R-GELD-03: the content carries no amounts and no dates', () => {
    const parsed = recurringTemplateInputSchema.parse({
      contactId: ID,
      content: { ...content, grossCents: 1, invoiceDate: '2027-01-31', contactId: ID },
      schedule,
    });
    expect(parsed.content).not.toHaveProperty('grossCents');
    expect(parsed.content).not.toHaveProperty('invoiceDate');
    expect(parsed.content).not.toHaveProperty('contactId');
  });

  it('keeps the subject of its mail on one line', () => {
    const parsed = updateRecurringTemplateRequestSchema.parse({
      revision: 1,
      contactId: ID,
      content,
      schedule,
      mail: { subject: 'Rechnung\r\nBcc: x@billjack.example', body: 'Guten Tag' },
    });
    expect(parsed.mail?.subject).toBe('Rechnung Bcc: x@billjack.example');
  });

  it('events carry IDs, dates and codes only', () => {
    const payload = RecurringRunCompleted.schema.parse({
      runId: ID,
      templateId: ID,
      periodStart: '2027-02-28',
      invoiceId: ID,
      outcome: 'draft',
      issue: 'send_blocked',
      errorCode: 'RECURRING_AUTO_SEND_NOT_POSSIBLE',
      caughtUp: false,
      trigger: 'schedule',
      nextRunDate: '2027-03-31',
      recipientName: 'Tischlerei Holzwerk GmbH',
    });
    expect(payload).not.toHaveProperty('recipientName');
    expect(
      RecurringRunCompleted.schema.safeParse({ ...payload, errorCode: 'Rechnung kaputt' }).success,
    ).toBe(false);
  });
});
