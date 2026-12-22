// R-ABO-05 against a real PostgreSQL: a service period is billed at most once per template – also
// when the rule, the start day or the interval changes. Saving moves the next date behind the
// billed period (the preview shows it), and a date whose period was billed anyway (a next date
// stored before) is skipped, recorded and put on the worklist instead of billed. Invented data.
import {
  recurringRunSchema,
  recurringTemplateSchema,
  type RecurringTemplateInput,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attentionItems } from './attention.ts';
import { runDueDates } from './runner.ts';
import {
  createContact,
  createTemplate,
  invoicesOf,
  runsOf,
  setUpCompany,
  startRecurringBed,
  templateInput,
  type RecurringBed,
} from './testing.ts';
import { recurringAttentionItems } from './work-items.ts';

let t: RecurringBed;
let contact: string;

beforeAll(async () => {
  t = await startRecurringBed();
  await setUpCompany(t, t.bed.workspaces.a);
  contact = await createContact(t, t.bed.workspaces.a);
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const run = (templateId: string) => t.inA((ctx) => runDueDates(ctx, t.deps, templateId));

const monthly = {
  intervalCount: 1,
  intervalUnit: 'month' as const,
  startDate: '2027-03-15',
  endDate: null,
  servicePeriodRule: 'calendar_month' as const,
};

const periodsOf = async (templateId: string) =>
  (await invoicesOf(t, templateId)).map(
    (invoice) => `${invoice.servicePeriodStart ?? ''}–${invoice.servicePeriodEnd ?? ''}`,
  );

async function change(
  templateId: string,
  revision: number,
  schedule: RecurringTemplateInput['schedule'],
) {
  const response = await t.call('PUT', `/${templateId}`, {
    session: t.sessions.owner,
    body: { ...templateInput(contact, { schedule }), revision },
  });
  expect(response.status, await response.clone().text()).toBe(200);
  return recurringTemplateSchema.parse(await response.json());
}

describe('R-ABO-05: one service period, one invoice', () => {
  it('R-ABO-05: "calendar_month" → "previous_month" after March was billed continues with April', async () => {
    t.setDay('2027-03-15');
    const template = await createTemplate(t, templateInput(contact, { schedule: monthly }));
    await run(template.id); // 15.03. → March

    t.setDay('2027-03-16');
    const changed = await change(template.id, template.revision, {
      ...monthly,
      servicePeriodRule: 'previous_month',
    });
    // 15.04. would bill March again: the next date is 15.05. (April), and the preview says so.
    expect(changed.billedUntil).toBe('2027-03-31');
    expect(changed.nextRunDate).toBe('2027-05-15');
    expect(changed.upcoming[0]).toEqual({
      date: '2027-05-15',
      servicePeriodStart: '2027-04-01',
      servicePeriodEnd: '2027-04-30',
    });

    t.setDay('2027-04-15');
    await run(template.id);
    t.setDay('2027-05-15');
    await run(template.id);
    expect(await periodsOf(template.id)).toEqual([
      '2027-03-01–2027-03-31',
      '2027-04-01–2027-04-30',
    ]);
  });

  it('R-ABO-05: a later start day (15th → 25th) does not bill March a second time', async () => {
    t.setDay('2027-03-15');
    const template = await createTemplate(t, templateInput(contact, { schedule: monthly }));
    await run(template.id);
    t.setDay('2027-03-16');
    const changed = await change(template.id, template.revision, {
      ...monthly,
      startDate: '2027-03-25',
    });
    expect(changed.nextRunDate).toBe('2027-04-25');
    t.setDay('2027-04-25');
    await run(template.id);
    expect(await periodsOf(template.id)).toEqual([
      '2027-03-01–2027-03-31',
      '2027-04-01–2027-04-30',
    ]);
  });

  it('R-ABO-05: a date whose period was billed is skipped, recorded and shown – not billed', async () => {
    t.setDay('2027-03-15');
    const template = await createTemplate(t, templateInput(contact, { schedule: monthly }));
    await run(template.id); // March
    // A template saved before this rule existed: "previous_month" with 15.04. as next date.
    await t.inA((ctx) =>
      ctx.db
        .update(schema.recurringTemplates)
        .set({ servicePeriodRule: 'previous_month', nextRunDate: '2027-04-15' })
        .where(eq(schema.recurringTemplates.id, template.id)),
    );
    t.setDay('2027-04-15');
    await run(template.id);

    expect(await periodsOf(template.id)).toEqual(['2027-03-01–2027-03-31']);
    const runs = await runsOf(t, template.id);
    expect(runs.map((entry) => [entry.periodStart, entry.status, entry.errorCode])).toEqual([
      ['2027-03-15', 'created', null],
      ['2027-04-15', 'skipped', 'RECURRING_PERIOD_ALREADY_BILLED'],
    ]);
    const skipped = runs[1];
    if (!skipped) throw new Error('no skipped run');

    // On the worklist until a person has seen it.
    expect(await t.inA((ctx) => attentionItems(ctx))).toContainEqual({
      kind: 'period_skipped',
      templateId: template.id,
      runId: skipped.id,
      periodStart: '2027-04-15',
      invoiceId: null,
      errorCode: 'RECURRING_PERIOD_ALREADY_BILLED',
    });
    expect(await t.inA((ctx) => recurringAttentionItems.load(ctx))).toContainEqual(
      expect.objectContaining({
        key: `recurring.attention:period_skipped:${skipped.id}`,
        kind: 'recurring_period_skipped',
        href: `/recurring/${template.id}`,
      }),
    );
    const seen = await t.call('POST', `/runs/${skipped.id}/acknowledge`, {
      session: t.sessions.owner,
    });
    expect(seen.status, await seen.clone().text()).toBe(200);
    expect(recurringRunSchema.parse(await seen.json())).toMatchObject({
      status: 'skipped',
      errorCode: 'RECURRING_PERIOD_ALREADY_BILLED',
    });
    expect(
      (await t.inA((ctx) => attentionItems(ctx))).filter((item) => item.runId === skipped.id),
    ).toEqual([]);

    // The schedule moved on: May bills April.
    t.setDay('2027-05-15');
    await run(template.id);
    expect(await periodsOf(template.id)).toEqual([
      '2027-03-01–2027-03-31',
      '2027-04-01–2027-04-30',
    ]);
  });
});
