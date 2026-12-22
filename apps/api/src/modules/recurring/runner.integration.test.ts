// The job of recurring invoices against a real PostgreSQL: dates and service periods on the
// invoices (R-ABO-01, R-ABO-02), exactly once (R-ABO-05), catching up (R-ABO-06), the stages and
// what stops them (R-ABO-03, R-ABO-04), the end (R-ABO-08) – and that a mail goes only to the
// billing e-mail of the invoice's contact.
import { recurringAttentionItemSchema, type RecurringAttentionItem } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, eq, ne, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listMessages } from '../delivery/public.ts';
import { getInvoice } from '../invoices/public.ts';
import { createRecurringJobs } from './jobs.ts';
import { listAttention } from './public.ts';
import { runDueDates } from './runner.ts';
import {
  changeBillingEmail,
  createContact,
  createTemplate,
  eventsOf,
  invoicesOf,
  runsOf,
  setUpCompany,
  setUpVerifiedMailbox,
  startRecurringBed,
  templateInput,
  type RecurringBed,
} from './testing.ts';

let t: RecurringBed;
let contact: string;
let contactWithoutEmail: string;

beforeAll(async () => {
  t = await startRecurringBed();
  await setUpCompany(t, t.bed.workspaces.a);
  await setUpVerifiedMailbox(t, t.bed.workspaces.a);
  contact = await createContact(t, t.bed.workspaces.a);
  contactWithoutEmail = await createContact(t, t.bed.workspaces.a, null, 'Bäckerei Sonnenkorn');
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const run = (templateId: string) => t.inA((ctx) => runDueDates(ctx, t.deps, templateId));
const attention = (): Promise<RecurringAttentionItem[]> =>
  t
    .inA((ctx) => listAttention(ctx))
    .then((items) => items.map((item) => recurringAttentionItemSchema.parse(item)));
const templateRow = (id: string) =>
  t.inA(async (ctx) => {
    const [row] = await ctx.db
      .select()
      .from(schema.recurringTemplates)
      .where(eq(schema.recurringTemplates.id, id));
    if (!row) throw new Error('template vanished');
    return row;
  });

describe('dates and service periods on the invoices', () => {
  it('R-ABO-01: start 31.01. monthly → 28.02., 31.03.; the period is the calendar month', async () => {
    t.setDay('2027-01-31');
    const template = await createTemplate(t, templateInput(contact));
    expect(template.nextRunDate).toBe('2027-01-31');
    for (const day of ['2027-01-31', '2027-02-28', '2027-03-31']) {
      t.setDay(day);
      await run(template.id);
    }
    const invoices = await invoicesOf(t, template.id);
    expect(
      invoices.map((invoice) => [
        invoice.invoiceDate,
        invoice.servicePeriodStart,
        invoice.servicePeriodEnd,
      ]),
    ).toEqual([
      ['2027-01-31', '2027-01-01', '2027-01-31'],
      ['2027-02-28', '2027-02-01', '2027-02-28'],
      ['2027-03-31', '2027-03-01', '2027-03-31'],
    ]);
    // R-ABO-07: an ordinary draft of the invoices module, the contact's address, amounts computed.
    const first = await t.inA((ctx) => getInvoice(ctx, invoices[0]?.id ?? ''));
    expect(first).toMatchObject({
      status: 'draft',
      kind: 'invoice',
      contactId: contact,
      grossCents: 5999,
      subject: 'Hosting Plan M',
      recurringTemplateId: template.id,
      recurringPeriodStart: '2027-01-31',
      recipient: {
        name: 'Tischlerei Holzwerk GmbH',
        addressLines: ['Werftstraße 8', '24143 Kiel'],
      },
    });
    expect((await templateRow(template.id)).nextRunDate).toBe('2027-04-30');
  });

  it('R-ABO-02: start 10.06. monthly "Termin zu Termin" → 10.12.–09.01. (RE-681)', async () => {
    t.setDay('2027-12-01');
    const template = await createTemplate(
      t,
      templateInput(contact, {
        schedule: {
          intervalCount: 1,
          intervalUnit: 'month',
          startDate: '2027-06-10',
          endDate: null,
          servicePeriodRule: 'run_to_next',
        },
      }),
    );
    // A new template never bills the past: the first date from today on.
    expect(template.nextRunDate).toBe('2027-12-10');
    t.setDay('2027-12-10');
    await run(template.id);
    const [invoice] = await invoicesOf(t, template.id);
    expect([invoice?.servicePeriodStart, invoice?.servicePeriodEnd]).toEqual([
      '2027-12-10',
      '2028-01-09',
    ]);
  });

  it('R-ABO-02: rule "none" bills the planned day as service date', async () => {
    t.setDay('2027-05-02');
    const template = await createTemplate(
      t,
      templateInput(contact, {
        schedule: {
          intervalCount: 2,
          intervalUnit: 'week',
          startDate: '2027-05-03',
          endDate: null,
          servicePeriodRule: 'none',
        },
      }),
    );
    t.setDay('2027-05-04');
    await run(template.id);
    const [invoice] = await invoicesOf(t, template.id);
    expect(invoice).toMatchObject({
      invoiceDate: '2027-05-04',
      serviceDate: '2027-05-03',
      servicePeriodStart: null,
    });
  });
});

describe('R-ABO-05: exactly once', () => {
  it('the job twice on the same day → one invoice', async () => {
    t.setDay('2027-04-01');
    const template = await createTemplate(
      t,
      templateInput(contact, {
        schedule: { ...templateInput(contact).schedule, startDate: '2027-04-05' },
      }),
    );
    t.setDay('2027-04-05');
    await run(template.id);
    await run(template.id);
    expect(await invoicesOf(t, template.id)).toHaveLength(1);
    expect(await runsOf(t, template.id)).toHaveLength(1);
  });

  it('two jobs at the same moment → one invoice (the template is locked, the date claimed)', async () => {
    t.setDay('2027-04-01');
    const template = await createTemplate(
      t,
      templateInput(contact, {
        schedule: { ...templateInput(contact).schedule, startDate: '2027-04-06' },
      }),
    );
    t.setDay('2027-04-06');
    await Promise.all([run(template.id), run(template.id), run(template.id)]);
    expect(await invoicesOf(t, template.id)).toHaveLength(1);
    expect(await runsOf(t, template.id)).toHaveLength(1);
  });

  it('even a template set back to a billed date bills it only once', async () => {
    t.setDay('2027-04-01');
    const template = await createTemplate(
      t,
      templateInput(contact, {
        schedule: { ...templateInput(contact).schedule, startDate: '2027-04-07' },
      }),
    );
    t.setDay('2027-04-07');
    await run(template.id);
    await t.inA((ctx) =>
      ctx.db
        .update(schema.recurringTemplates)
        .set({ nextRunDate: '2027-04-07' })
        .where(eq(schema.recurringTemplates.id, template.id)),
    );
    await run(template.id);
    expect(await invoicesOf(t, template.id)).toHaveLength(1);
    expect((await templateRow(template.id)).nextRunDate).toBe('2027-05-07');
  });

  it('the hourly job queues each due template and runs it', async () => {
    t.setDay('2027-06-01');
    const template = await createTemplate(
      t,
      templateInput(contact, {
        schedule: { ...templateInput(contact).schedule, startDate: '2027-06-03' },
      }),
    );
    t.setDay('2027-06-03');
    const { schedule } = createRecurringJobs(t.deps);
    await t.inA((ctx) => ctx.enqueue(schedule, {}));
    await t.bed.settle();
    await t.inA((ctx) => ctx.enqueue(schedule, {}));
    await t.bed.settle();
    const invoices = await invoicesOf(t, template.id);
    expect(invoices).toHaveLength(1);
    const events = await eventsOf(t, template.id);
    const completed = events.find((event) => event.type === 'recurring.run_completed');
    expect(completed).toMatchObject({ actorKind: 'job', actorLabel: 'recurring.run_template' });
    // The audit names the template by its ID only – no name, no customer, no subject.
    expect(completed?.summary).toBe(
      `Automatik: Abo ${template.id}: Rechnung für 2027-06-03 erzeugt`,
    );
  });
});

describe('R-ABO-06: missed dates are made up', () => {
  it('three days down: invoice dated today, planned period, reported', async () => {
    t.setDay('2027-03-01');
    const template = await createTemplate(
      t,
      templateInput(contact, {
        schedule: { ...templateInput(contact).schedule, startDate: '2027-01-07' },
      }),
    );
    expect(template.nextRunDate).toBe('2027-03-07');
    t.setDay('2027-03-10');
    await run(template.id);
    const [invoice] = await invoicesOf(t, template.id);
    expect(invoice).toMatchObject({
      invoiceDate: '2027-03-10',
      servicePeriodStart: '2027-03-01',
      servicePeriodEnd: '2027-03-31',
      recurringPeriodStart: '2027-03-07',
    });
    const [runRow] = await runsOf(t, template.id);
    expect(runRow).toMatchObject({ caughtUp: true, status: 'created', outcome: 'draft' });
    expect(await attention()).toContainEqual({
      kind: 'caught_up',
      templateId: template.id,
      runId: runRow?.id,
      periodStart: '2027-03-07',
      invoiceId: invoice?.id,
      errorCode: null,
    });
    // Seen: it leaves the worklist.
    const ack = await t.call('POST', `/runs/${runRow?.id ?? ''}/acknowledge`, {
      session: t.sessions.owner,
    });
    expect(ack.status).toBe(200);
    expect((await attention()).some((item) => item.runId === runRow?.id)).toBe(false);
  });

  it('at most twelve at once; the rest follows with the next run and is reported meanwhile', async () => {
    t.setDay('2026-01-01');
    const template = await createTemplate(
      t,
      templateInput(contact, {
        schedule: { ...templateInput(contact).schedule, startDate: '2026-01-15' },
      }),
    );
    t.setDay('2027-03-20');
    await run(template.id);
    expect(await invoicesOf(t, template.id)).toHaveLength(12);
    expect((await templateRow(template.id)).nextRunDate).toBe('2027-01-15');
    expect(await attention()).toContainEqual({
      kind: 'backlog',
      templateId: template.id,
      runId: null,
      periodStart: null,
      invoiceId: null,
      errorCode: null,
    });
    await run(template.id);
    const invoices = await invoicesOf(t, template.id);
    expect(invoices).toHaveLength(15);
    expect(invoices.at(-1)?.recurringPeriodStart).toBe('2027-03-15');
    expect(
      (await attention()).some(
        (item) => item.kind === 'backlog' && item.templateId === template.id,
      ),
    ).toBe(false);
  });

  it('a paused template bills nothing, and resuming does not bill the pause', async () => {
    t.setDay('2027-07-01');
    const template = await createTemplate(
      t,
      templateInput(contact, {
        schedule: { ...templateInput(contact).schedule, startDate: '2027-07-02' },
      }),
    );
    const paused = await t.call('POST', `/${template.id}/pause`, { session: t.sessions.owner });
    expect(paused.status).toBe(200);
    t.setDay('2027-09-10');
    await run(template.id);
    expect(await invoicesOf(t, template.id)).toHaveLength(0);
    const resumed = await t.call('POST', `/${template.id}/resume`, { session: t.sessions.owner });
    expect(await resumed.json()).toMatchObject({ status: 'active', nextRunDate: '2027-10-02' });
    await run(template.id);
    expect(await invoicesOf(t, template.id)).toHaveLength(0);
  });
});

describe('R-ABO-03, R-ABO-04: the stages', () => {
  it('remind: the date waits in "Erstellbereit" without an invoice', async () => {
    t.setDay('2027-08-01');
    const template = await createTemplate(
      t,
      templateInput(contact, {
        automation: 'remind',
        schedule: { ...templateInput(contact).schedule, startDate: '2027-08-02' },
      }),
    );
    t.setDay('2027-08-02');
    await run(template.id);
    expect(await invoicesOf(t, template.id)).toHaveLength(0);
    const [waiting] = await runsOf(t, template.id);
    expect(waiting?.status).toBe('due');
    expect(await attention()).toContainEqual(
      expect.objectContaining({ kind: 'run_due', runId: waiting?.id }),
    );
    // A person creates it – as a draft.
    const created = await t.call('POST', `/runs/${waiting?.id ?? ''}/generate`, {
      session: t.sessions.owner,
    });
    expect(created.status).toBe(200);
    expect(await created.json()).toMatchObject({ status: 'created', outcome: 'draft' });
    expect(await invoicesOf(t, template.id)).toHaveLength(1);
  });

  it('finalize: the invoice gets its number and PDF, no mail', async () => {
    t.setDay('2027-08-01');
    const template = await createTemplate(
      t,
      templateInput(contact, {
        automation: 'finalize',
        schedule: { ...templateInput(contact).schedule, startDate: '2027-08-03' },
      }),
    );
    t.setDay('2027-08-03');
    await run(template.id);
    const [invoice] = await invoicesOf(t, template.id);
    expect(invoice).toMatchObject({ status: 'open' });
    expect(invoice?.number).toMatch(/\d/);
    const [runRow] = await runsOf(t, template.id);
    expect(runRow).toMatchObject({ outcome: 'finalized', issue: null, mailMessageId: null });
    expect(
      await t.inA((ctx) => listMessages(ctx, { type: 'invoice', id: invoice?.id ?? '' })),
    ).toEqual([]);
  });

  it('finalize and send without a billing e-mail → draft and a worklist entry, no mail', async () => {
    t.setDay('2027-08-01');
    const template = await createTemplate(
      t,
      templateInput(contactWithoutEmail, {
        automation: 'finalize_and_send',
        schedule: { ...templateInput(contact).schedule, startDate: '2027-08-04' },
      }),
    );
    expect(template).toMatchObject({ autoSendReady: false, billingEmailMissing: true });
    t.setDay('2027-08-04');
    await run(template.id);
    const [invoice] = await invoicesOf(t, template.id);
    expect(invoice).toMatchObject({ status: 'draft', number: null });
    const [runRow] = await runsOf(t, template.id);
    expect(runRow).toMatchObject({
      status: 'created',
      outcome: 'draft',
      issue: 'send_blocked',
      errorCode: 'RECURRING_AUTO_SEND_NOT_POSSIBLE',
      mailMessageId: null,
    });
    expect(await attention()).toContainEqual({
      kind: 'send_blocked',
      templateId: template.id,
      runId: runRow?.id,
      periodStart: '2027-08-04',
      invoiceId: invoice?.id,
      errorCode: 'RECURRING_AUTO_SEND_NOT_POSSIBLE',
    });
  });

  it('finalize and send: the mail goes to the billing e-mail the contact has at that moment', async () => {
    const customer = await createContact(
      t,
      t.bed.workspaces.a,
      'Rechnung@Moewe.example',
      'Café Möwe',
    );
    t.setDay('2027-08-01');
    const template = await createTemplate(
      t,
      templateInput(customer, {
        automation: 'finalize_and_send',
        mail: {
          subject: 'Ihre Rechnung {{document.number}}',
          body: '{{contact.greeting}},\nanbei {{document.number}}.',
        },
        schedule: { ...templateInput(contact).schedule, startDate: '2027-08-05' },
      }),
    );
    expect(template.autoSendReady).toBe(true);
    // The contact changes its address after the template was saved.
    await changeBillingEmail(t, customer, 'Neu.Buchhaltung@Moewe.example');
    t.setDay('2027-08-05');
    await run(template.id);
    const [invoice] = await invoicesOf(t, template.id);
    expect(invoice?.status).toBe('open');
    const [runRow] = await runsOf(t, template.id);
    expect(runRow).toMatchObject({ outcome: 'queued', issue: null, errorCode: null });
    const messages = await t.inA((ctx) =>
      listMessages(ctx, { type: 'invoice', id: invoice?.id ?? '' }),
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      id: runRow?.mailMessageId,
      to: ['neu.buchhaltung@moewe.example'],
      cc: [],
      bcc: [],
      subject: `Ihre Rechnung ${invoice?.number ?? ''}`,
    });
    expect(messages[0]?.body).toContain(invoice?.number ?? 'x');
  });

  it('finalize and send of a contact that lost its e-mail meanwhile: no mail to anyone', async () => {
    const customer = await createContact(
      t,
      t.bed.workspaces.a,
      'info@leuchtturm.example',
      'Leuchtturm Verlag',
    );
    t.setDay('2027-08-01');
    const template = await createTemplate(
      t,
      templateInput(customer, {
        automation: 'finalize_and_send',
        schedule: { ...templateInput(contact).schedule, startDate: '2027-08-06' },
      }),
    );
    await t.inA((ctx) =>
      ctx.db.delete(schema.contactChannels).where(eq(schema.contactChannels.contactId, customer)),
    );
    t.setDay('2027-08-06');
    await run(template.id);
    const [invoice] = await invoicesOf(t, template.id);
    expect(invoice?.status).toBe('draft');
    const count = await t.inA((ctx) =>
      ctx.db
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.mailMessages)
        .where(eq(schema.mailMessages.entityId, invoice?.id ?? '')),
    );
    expect(count[0]?.n).toBe(0);
  });

  it('a PDF that cannot be made: the invoice stays a draft, no number is used up', async () => {
    t.setDay('2027-09-01');
    const template = await createTemplate(
      t,
      templateInput(contact, {
        automation: 'finalize',
        schedule: { ...templateInput(contact).schedule, startDate: '2027-09-02' },
      }),
    );
    t.renderer.fail = true;
    t.setDay('2027-09-02');
    try {
      await run(template.id);
    } finally {
      t.renderer.fail = false;
    }
    const [invoice] = await invoicesOf(t, template.id);
    expect(invoice).toMatchObject({ status: 'draft', number: null, pdfFileId: null });
    const [runRow] = await runsOf(t, template.id);
    expect(runRow).toMatchObject({
      outcome: 'draft',
      issue: 'finalize_blocked',
      errorCode: 'INVOICE_PDF_FAILED',
    });
    // The template moved on regardless.
    expect((await templateRow(template.id)).nextRunDate).toBe('2027-10-02');
  });

  it('an invoice that cannot be created: the run fails visibly and can be tried again', async () => {
    t.setDay('2027-09-01');
    const template = await createTemplate(
      t,
      templateInput(contact, {
        schedule: { ...templateInput(contact).schedule, startDate: '2027-09-03' },
      }),
    );
    // A broken reference the invoices module refuses (written past the API on purpose).
    const unknownProduct = '01939f6e-0000-7000-8000-0000000000ff';
    const broken = {
      ...templateInput(contact).content,
      items: [{ ...templateInput(contact).content.items[0], productId: unknownProduct }],
    };
    await t.inA((ctx) =>
      ctx.db
        .update(schema.recurringTemplates)
        .set({ content: broken })
        .where(eq(schema.recurringTemplates.id, template.id)),
    );
    t.setDay('2027-09-03');
    await run(template.id);
    expect(await invoicesOf(t, template.id)).toHaveLength(0);
    const [failed] = await runsOf(t, template.id);
    expect(failed).toMatchObject({ status: 'failed', errorCode: 'VALIDATION_FAILED' });
    expect(await attention()).toContainEqual(
      expect.objectContaining({ kind: 'run_failed', runId: failed?.id }),
    );
    // Fixed, then tried again by a person.
    await t.inA((ctx) =>
      ctx.db
        .update(schema.recurringTemplates)
        .set({ content: templateInput(contact).content })
        .where(eq(schema.recurringTemplates.id, template.id)),
    );
    const retried = await t.call('POST', `/runs/${failed?.id ?? ''}/generate`, {
      session: t.sessions.owner,
    });
    expect(await retried.json()).toMatchObject({ status: 'created', errorCode: null });
    expect(await invoicesOf(t, template.id)).toHaveLength(1);
  });
});

describe('R-ABO-08: the end', () => {
  it('bills up to the end date, waits for it to pass, then ends', async () => {
    t.setDay('2027-10-01');
    const template = await createTemplate(
      t,
      templateInput(contact, {
        schedule: {
          ...templateInput(contact).schedule,
          startDate: '2027-10-07',
          endDate: '2027-11-15',
        },
      }),
    );
    t.setDay('2027-11-08');
    await run(template.id);
    expect(await invoicesOf(t, template.id)).toHaveLength(2);
    expect(await templateRow(template.id)).toMatchObject({ status: 'active', nextRunDate: null });
    t.setDay('2027-11-15');
    await run(template.id);
    expect((await templateRow(template.id)).status).toBe('active');
    t.setDay('2027-11-16');
    // The schedule job runs every template of the workspace that is due. The templates of the
    // tests above would all catch up months of invoices now (each with a PDF) – far more work
    // than this test is about, and enough to run into its time limit. They pause here.
    await t.inA((ctx) =>
      ctx.db
        .update(schema.recurringTemplates)
        .set({ status: 'paused', pausedAt: new Date() })
        .where(
          and(
            eq(schema.recurringTemplates.status, 'active'),
            ne(schema.recurringTemplates.id, template.id),
          ),
        ),
    );
    const { schedule } = createRecurringJobs(t.deps);
    await t.inA((ctx) => ctx.enqueue(schedule, {}));
    await t.bed.settle();
    expect((await templateRow(template.id)).status).toBe('ended');
    expect(await invoicesOf(t, template.id)).toHaveLength(2);
    const ended = (await eventsOf(t, template.id)).find(
      (event) => event.type === 'recurring.template_ended',
    );
    expect(ended?.payload).toEqual({ templateId: template.id, reason: 'end_date' });
  });
});

describe('events carry IDs, dates and codes only', () => {
  it('no customer name, address, subject or e-mail in any event of the module', async () => {
    const rows = await t.inA((ctx) =>
      ctx.db
        .select()
        .from(schema.outboxEvents)
        .where(sql`${schema.outboxEvents.type} like 'recurring.%'`),
    );
    expect(rows.length).toBeGreaterThan(10);
    const text = JSON.stringify(rows.map((row) => [row.payload, row.summary, row.diff]));
    for (const secret of ['Holzwerk', 'Möwe', 'Hosting', 'Werftstraße', '@', 'Sonnenkorn']) {
      expect(text).not.toContain(secret);
    }
  });
});
