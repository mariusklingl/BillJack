// Dunning through the routes (INV-16, INV-18): levels as settings (defaults until saved,
// reading never writes), the worklist of overdue invoices with the suggested level, letters with a
// stored PDF and amounts as entered (R-MAHN-01), never sent by themselves; paid invoices drop out.
import {
  DEFAULT_DUNNING_LEVELS,
  dunningCandidateListSchema,
  dunningEvents,
  dunningNoticeListSchema,
  dunningNoticeSchema,
  dunningSettingsSchema,
  workItemSchema,
  type Invoice,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { formatMoney } from '@billjack/domain';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyPayment } from '../invoices/public.ts';
import { listDunnableInvoices } from './public.ts';
import { dueDunningItems } from './work-items.ts';
import {
  createContact,
  errorOf,
  finalizedInvoice,
  readJson,
  setUpCompany,
  startDunningBed,
  type DunningBed,
} from './testing.ts';

let t: DunningBed;
let contactId: string;
/** Due 2027-01-19: 45 days overdue on 2027-03-05. */
let old: Invoice;
/** Due 2027-02-24: 9 days overdue. */
let recent: Invoice;
/** Due 2027-03-01: 4 days overdue – nothing to do yet. */
let fresh: Invoice;

beforeAll(async () => {
  t = await startDunningBed();
  await setUpCompany(t, t.bed.workspaces.a);
  await setUpCompany(t, t.bed.workspaces.b);
  contactId = await createContact(t, t.bed.workspaces.a);
  old = await finalizedInvoice(t, t.bed.workspaces.a, contactId, '2027-01-05');
  recent = await finalizedInvoice(t, t.bed.workspaces.a, contactId, '2027-02-10', 40_000);
  fresh = await finalizedInvoice(t, t.bed.workspaces.a, contactId, '2027-02-15');
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const candidates = async (scope: 'due' | 'all' = 'due', session = t.sessions.readonly) =>
  readJson(await t.call('GET', `/candidates?scope=${scope}`, { session }), 200, (v) =>
    dunningCandidateListSchema.parse(v),
  );

const createBody = (invoice: Invoice, overrides: Record<string, unknown> = {}) => ({
  invoiceId: invoice.id,
  level: 1,
  paymentDeadline: '2027-03-12',
  feeCents: 0,
  interestCents: 0,
  letterText: DEFAULT_DUNNING_LEVELS[0]?.letterText ?? '',
  ...overrides,
});

describe('levels', () => {
  it('reads the defaults without writing; saving replaces them (manage only, no token)', async () => {
    const read = await readJson(
      await t.call('GET', '/settings', { session: t.sessions.readonly }),
      200,
      (v) => dunningSettingsSchema.parse(v),
    );
    expect(read.isDefault).toBe(true);
    expect(read.levels.map((level) => level.daysAfterDue)).toEqual([7, 14, 28]);
    const rows = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db.select().from(schema.dunningLevels),
    );
    expect(rows).toEqual([]);

    const levels = read.levels.map((level) => ({ ...level }));
    const member = await t.call('PUT', '/settings', {
      session: t.sessions.member,
      body: { levels },
    });
    expect(member.status).toBe(403);
    const saved = await readJson(
      await t.call('PUT', '/settings', { session: t.sessions.owner, body: { levels } }),
      200,
      (v) => dunningSettingsSchema.parse(v),
    );
    expect(saved.isDefault).toBe(false);
    expect(saved.levels).toEqual(levels);
  });

  it('refuses levels out of order, falling days and unknown placeholders', async () => {
    const levels = DEFAULT_DUNNING_LEVELS.map((level) => ({ ...level }));
    const falling = await t.call('PUT', '/settings', {
      session: t.sessions.owner,
      body: { levels: [levels[0], { ...levels[1], daysAfterDue: 5 }] },
    });
    expect(falling.status).toBe(400);
    const unknown = await t.call('PUT', '/settings', {
      session: t.sessions.owner,
      body: { levels: [{ ...levels[0], subject: 'Erinnerung {{offer.number}}' }] },
    });
    expect(unknown.status).toBe(400);
    expect(JSON.stringify((await errorOf(unknown)).details)).toContain('levels.0.subject');
    expect((await t.call('GET', '/settings')).status).toBe(401);
  });
});

describe('worklist', () => {
  it('suggests the level by the days after the due date; nothing is written or sent', async () => {
    const due = await candidates();
    const byId = new Map(due.items.map((item) => [item.invoiceId, item]));
    // R-MAHN-01: 45 days overdue without any letter – the reminder first, not the 2nd dunning.
    expect(byId.get(old.id)).toMatchObject({ daysOverdue: 45, suggestedLevel: 1, lastLevel: null });
    expect(byId.get(recent.id)).toMatchObject({ daysOverdue: 9, suggestedLevel: 1 });
    expect(byId.has(fresh.id)).toBe(false);
    const all = await candidates('all');
    expect(all.items.find((item) => item.invoiceId === fresh.id)).toMatchObject({
      daysOverdue: 4,
      suggestedLevel: null,
    });
    const listed = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => listDunnableInvoices(ctx));
    expect(listed.map((item) => item.invoiceId).sort()).toEqual([old.id, recent.id].sort());
    // PLT-05: one entry on the worklist for all letters that are due, with the open sum.
    const entries = await t.bed.inWorkspace(t.bed.workspaces.a, async (ctx) => [
      ...(await dueDunningItems.load(ctx)),
    ]);
    expect(entries.map((item) => workItemSchema.parse(item))).toEqual([
      expect.objectContaining({
        key: 'dunning.due',
        kind: 'dunning_due',
        href: '/dunning',
        count: 2,
        title: '2 Rechnungen: Zahlungserinnerung oder Mahnung fällig',
        dueDate: old.dueDate,
      }),
    ]);
    expect(entries[0]?.detail).toBe(
      `${formatMoney(listed.reduce((sum, item) => sum + item.openCents, 0))} offen`,
    );
    const foreign = await t.bed.inWorkspace(t.bed.workspaces.b, async (ctx) => [
      ...(await dueDunningItems.load(ctx)),
    ]);
    expect(foreign).toEqual([]);
    expect((await candidates('due', t.sessions.ownerB)).items).toEqual([]);
  });
});

describe('letters', () => {
  it('a letter freezes amounts as entered, texts resolved and the PDF; the worklist moves on', async () => {
    const response = await t.call('POST', '/notices', {
      session: t.sessions.member,
      body: createBody(recent, { feeCents: 500, interestCents: 123 }),
    });
    const notice = await readJson(response, 201, (v) => dunningNoticeSchema.parse(v));
    expect(notice).toMatchObject({
      invoiceId: recent.id,
      invoiceNumber: recent.number,
      level: 1,
      levelName: 'Zahlungserinnerung',
      noticeDate: '2027-03-05',
      dueDate: '2027-02-24',
      daysOverdue: 9,
      openCents: 40_000,
      feeCents: 500,
      interestCents: 123,
      totalCents: 40_623,
      sentAt: null,
    });
    expect(notice.subject).toBe(`Zahlungserinnerung zur Rechnung ${recent.number ?? ''}`);
    expect(notice.letterText).toContain('Offen sind noch 400,00');
    expect(notice.letterText).toContain('bis zum 12.03.2027');
    expect(notice.letterText).not.toContain('{{');
    expect(notice.pdf.mime).toBe('application/pdf');
    expect(t.renderer.inputs.at(-1)).toMatchObject({
      title: 'Zahlungserinnerung',
      totalCents: 40_623,
    });

    const [event] = (
      await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
        ctx.db
          .select()
          .from(schema.outboxEvents)
          .where(
            and(
              eq(schema.outboxEvents.workspaceId, ctx.workspaceId),
              eq(schema.outboxEvents.type, dunningEvents.DunningNoticeCreated.type),
            ),
          ),
      )
    ).filter((row) => (row.payload as { noticeId: string }).noticeId === notice.id);
    expect(event?.payload).toEqual({
      noticeId: notice.id,
      invoiceId: recent.id,
      level: 1,
      openCents: 40_000,
      feeCents: 500,
      interestCents: 123,
      totalCents: 40_623,
      pdfFileId: notice.pdf.id,
    });

    // Nothing was queued for sending.
    const mails = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db.select().from(schema.mailMessages),
    );
    expect(mails).toEqual([]);

    const after = await candidates('all');
    expect(after.items.find((item) => item.invoiceId === recent.id)).toMatchObject({
      lastLevel: 1,
      lastNoticeDate: '2027-03-05',
      suggestedLevel: null,
    });

    const history = await readJson(
      await t.call('GET', `/notices?invoiceId=${recent.id}`, { session: t.sessions.readonly }),
      200,
      (v) => dunningNoticeListSchema.parse(v),
    );
    expect(history.items.map((item) => item.id)).toEqual([notice.id]);
    const pdf = await t.call('GET', `/notices/${notice.id}/pdf?download=1`, {
      session: t.sessions.readonly,
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-disposition')).toContain('attachment');
  });

  it('two clicks at once write one letter', async () => {
    const body = createBody(old, { level: 3, letterText: DEFAULT_DUNNING_LEVELS[2]?.letterText });
    const [a, b] = await Promise.all([
      t.call('POST', '/notices', { session: t.sessions.owner, body }),
      t.call('POST', '/notices', { session: t.sessions.owner, body }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    const first = dunningNoticeSchema.parse(await a.json());
    const second = dunningNoticeSchema.parse(await b.json());
    expect(first.id).toBe(second.id);
  });

  it('refuses an unknown level, a past deadline and unknown placeholders', async () => {
    // 4 days overdue is overdue: the level is the person's choice, the worklist only suggests.
    const early = await t.call('POST', '/notices', {
      session: t.sessions.owner,
      body: createBody(fresh, { level: 1 }),
    });
    expect(early.status).toBe(201);

    const level = await t.call('POST', '/notices', {
      session: t.sessions.owner,
      body: createBody(old, { level: 5 }),
    });
    expect(level.status).toBe(422);
    expect(await errorOf(level)).toMatchObject({
      code: 'DUNNING_LEVEL_UNKNOWN',
      details: { level: 5 },
    });

    const deadline = await t.call('POST', '/notices', {
      session: t.sessions.owner,
      body: createBody(old, { level: 2, paymentDeadline: '2027-03-04' }),
    });
    expect(deadline.status).toBe(422);
    expect((await errorOf(deadline)).details).toEqual({ noticeDate: '2027-03-05' });

    const placeholder = await t.call('POST', '/notices', {
      session: t.sessions.owner,
      body: createBody(old, { level: 2, letterText: 'Hallo {{offer.number}}' }),
    });
    expect(placeholder.status).toBe(422);
    expect((await errorOf(placeholder)).details).toEqual({ unknown: ['offer.number'] });
  });

  it('R-MAHN-01: the next level waits for the payment deadline of the last letter', async () => {
    // Due on 15.02., 18 days overdue on 05.03.: by the days alone the 1. Mahnung would be due.
    const waiting = await finalizedInvoice(t, t.bed.workspaces.a, contactId, '2027-02-01');
    const created = await t.call('POST', '/notices', {
      session: t.sessions.member,
      body: createBody(waiting),
    });
    expect(created.status).toBe(201);
    const ofWaiting = async (scope: 'due' | 'all') =>
      (await candidates(scope)).items.find((item) => item.invoiceId === waiting.id);

    // The reminder asks for payment by 12.03.: until then nothing is suggested or listed as due.
    expect(await ofWaiting('all')).toMatchObject({
      lastLevel: 1,
      deadlineRunsUntil: '2027-03-12',
      suggestedLevel: null,
    });
    expect(await ofWaiting('due')).toBeUndefined();
    try {
      t.bed.clock.set('2027-03-12T09:30:00.000Z');
      expect(await ofWaiting('all')).toMatchObject({ lastLevel: 1, suggestedLevel: null });
      t.bed.clock.set('2027-03-13T09:30:00.000Z');
      expect(await ofWaiting('all')).toMatchObject({
        lastLevel: 1,
        deadlineRunsUntil: null,
        suggestedLevel: 2,
      });
      expect(await ofWaiting('due')).toMatchObject({ suggestedLevel: 2 });
    } finally {
      t.bed.clock.set('2027-03-05T09:30:00.000Z');
    }
  });

  it('an invoice not yet due is not dunnable', async () => {
    const notDue = await finalizedInvoice(t, t.bed.workspaces.a, contactId, '2027-03-01');
    const refused = await t.call('POST', '/notices', {
      session: t.sessions.owner,
      body: createBody(notDue),
    });
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toMatchObject({
      code: 'DUNNING_NOT_DUNNABLE',
      details: { reason: 'not_overdue' },
    });
  });

  it('a paid invoice drops out and cannot be dunned', async () => {
    const paid = await finalizedInvoice(t, t.bed.workspaces.a, contactId, '2027-01-10', 10_000);
    expect((await candidates()).items.some((item) => item.invoiceId === paid.id)).toBe(true);
    await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => applyPayment(ctx, paid.id, 10_000));
    expect((await candidates('all')).items.some((item) => item.invoiceId === paid.id)).toBe(false);
    const refused = await t.call('POST', '/notices', {
      session: t.sessions.owner,
      body: createBody(paid),
    });
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toMatchObject({
      code: 'DUNNING_NOT_DUNNABLE',
      details: { reason: 'not_open' },
    });
  });

  it('a failing renderer is DUNNING_PDF_FAILED and writes nothing', async () => {
    t.renderer.fail = true;
    try {
      const response = await t.call('POST', '/notices', {
        session: t.sessions.owner,
        body: createBody(old, { level: 2, letterText: 'Guten Tag' }),
      });
      expect(response.status).toBe(502);
      expect((await errorOf(response)).code).toBe('DUNNING_PDF_FAILED');
    } finally {
      t.renderer.fail = false;
    }
    const history = await readJson(
      await t.call('GET', `/notices?invoiceId=${old.id}`, { session: t.sessions.owner }),
      200,
      (v) => dunningNoticeListSchema.parse(v),
    );
    expect(history.items.map((item) => item.level)).toEqual([3]);
  });

  it('roles and workspaces: 401, read-only 403, foreign 404, invalid 400', async () => {
    expect((await t.call('POST', '/notices', { body: createBody(old) })).status).toBe(401);
    expect(
      (await t.call('POST', '/notices', { session: t.sessions.readonly, body: createBody(old) }))
        .status,
    ).toBe(403);
    const foreign = await t.call('POST', '/notices', {
      session: t.sessions.ownerB,
      body: createBody(old),
    });
    expect(foreign.status).toBe(404);
    expect(
      (await t.call('GET', `/notices?invoiceId=${old.id}`, { session: t.sessions.ownerB })).status,
    ).toBe(404);
    const invalid = await t.call('POST', '/notices', {
      session: t.sessions.owner,
      body: createBody(old, { feeCents: -1 }),
    });
    expect(invalid.status).toBe(400);
  });
});
