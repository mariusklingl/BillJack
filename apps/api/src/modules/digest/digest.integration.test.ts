// The brief into one's own mailbox against a real PostgreSQL, the real job queue
// and the memory mailer: the setting of a person, the probe mail, who is due when, what the mail
// names, sending once per period, an empty week, a failing mail server, a locked person, another
// workspace. Everything invented.
import {
  digestSettingsSchema,
  MAX_DIGEST_ATTEMPTS,
  type DigestSettings,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readingAs } from '../../kernel/index.ts';
import { listRoutes } from '../../kernel/registry/registry.ts';
import {
  errorOf,
  item,
  readJson,
  runsOf,
  setUp,
  startDigestBed,
  type DigestBed,
} from './testing.ts';
import { sendDigest } from './send.ts';
import { failedDigestItems } from './work-items.ts';

let t: DigestBed;
let noMail: DigestBed;

const OWNER_MAIL = 'owner@billjack.example';
const SECRETS = ['Holzwerk', '1.234,56', 'RE-2046', 'RE-2047', 'Beleg geheim'];

beforeAll(async () => {
  t = await startDigestBed();
  noMail = await startDigestBed({ mailConfigured: false });
}, 300_000);

afterAll(async () => {
  await t?.bed.close();
  await noMail?.bed.close();
});

beforeEach(async () => {
  t.bed.mailer.clear();
  t.feed.items = [];
  t.feed.writerItems = [];
  // Every test starts with nobody switched on (a setting is never deleted, only switched off).
  await t.inA((ctx) => ctx.db.update(schema.digestSettings).set({ enabled: false }));
});

afterEach(() => {
  vi.restoreAllMocks();
});

const settingsBody = (overrides: Partial<DigestSettings> = {}) => ({
  enabled: true,
  cadence: 'weekly',
  weekday: 3,
  withAmounts: false,
  sendEmpty: false,
  ...overrides,
});

describe('GET /digest/settings', () => {
  it('shows the defaults to a person who never saved anything – and writes nothing', async () => {
    const before = await t.inA((ctx) => ctx.db.select().from(schema.digestSettings));
    const response = await t.call('GET', '/settings', { session: t.sessions.readonly });
    expect(digestSettingsSchema.parse(await readJson(response))).toEqual({
      enabled: false,
      cadence: 'weekly',
      weekday: 1,
      withAmounts: false,
      sendEmpty: false,
      mailAvailable: true,
      lastRun: null,
      updatedAt: null,
    });
    const after = await t.inA((ctx) => ctx.db.select().from(schema.digestSettings));
    expect(after).toHaveLength(before.length);
  });

  it('answers 401 without a session', async () => {
    expect((await t.call('GET', '/settings')).status).toBe(401);
  });

  it('tells a page that the instance has no mail server', async () => {
    const response = await noMail.call('GET', '/settings', { session: noMail.sessions.owner });
    expect((await readJson<DigestSettings>(response)).mailAvailable).toBe(false);
  });
});

describe('PUT /digest/settings', () => {
  it('saves the setting of the person who asks – and of nobody else', async () => {
    const response = await t.call('PUT', '/settings', {
      session: t.sessions.member,
      body: settingsBody({ withAmounts: true }),
    });
    const saved = digestSettingsSchema.parse(await readJson(response));
    expect(saved).toMatchObject({ enabled: true, weekday: 3, withAmounts: true, lastRun: null });
    expect(saved.updatedAt).not.toBeNull();
    // The owner of the same workspace still has the defaults.
    const other = await readJson<DigestSettings>(
      await t.call('GET', '/settings', { session: t.sessions.owner }),
    );
    expect(other).toMatchObject({ enabled: false, withAmounts: false, weekday: 1 });
    // …and the member sees their own again.
    const again = await readJson<DigestSettings>(
      await t.call('GET', '/settings', { session: t.sessions.member }),
    );
    expect(again).toMatchObject({ enabled: true, weekday: 3, withAmounts: true });
  });

  it('lets the role "Lesen" switch on the brief for themselves', async () => {
    const response = await t.call('PUT', '/settings', {
      session: t.sessions.readonly,
      body: settingsBody(),
    });
    expect(response.status).toBe(200);
  });

  it('records one event per change with flags only – no address, no title', async () => {
    await t.call('PUT', '/settings', { session: t.sessions.owner, body: settingsBody() });
    await t.call('PUT', '/settings', { session: t.sessions.owner, body: settingsBody() });
    const events = await t.inA((ctx) =>
      ctx.db
        .select()
        .from(schema.outboxEvents)
        .where(
          and(
            eq(schema.outboxEvents.type, 'digest.settings_changed'),
            sql`${schema.outboxEvents.payload}->>'userId' = ${t.bed.users.owner.id}`,
          ),
        ),
    );
    // Switching on once is one event; saving the same again records nothing.
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toEqual({
      userId: t.bed.users.owner.id,
      enabled: true,
      cadence: 'weekly',
      withAmounts: false,
    });
    expect(JSON.stringify(events[0])).not.toContain('billjack.example');
  });

  it('refuses a weekday outside 1 … 7, an unknown cadence, a missing or an extra field', async () => {
    for (const body of [
      settingsBody({ weekday: 0 }),
      settingsBody({ weekday: 8 }),
      { ...settingsBody(), cadence: 'daily' },
      { enabled: true },
      { ...settingsBody(), recipient: 'andere@billjack.example' },
    ]) {
      const error = await errorOf(
        await t.call('PUT', '/settings', { session: t.sessions.owner, body }),
      );
      expect(error.status).toBe(400);
      expect(error.code).toBe('VALIDATION_FAILED');
    }
  });

  it('answers 401 without a session', async () => {
    expect((await t.call('PUT', '/settings', { body: settingsBody() })).status).toBe(401);
  });

  it('cannot be switched on while the instance has no mail server – but can be switched off', async () => {
    const error = await errorOf(
      await noMail.call('PUT', '/settings', {
        session: noMail.sessions.owner,
        body: settingsBody(),
      }),
    );
    expect(error).toEqual({ status: 409, code: 'DIGEST_MAIL_UNAVAILABLE', details: undefined });
    const off = await noMail.call('PUT', '/settings', {
      session: noMail.sessions.owner,
      body: settingsBody({ enabled: false }),
    });
    expect(off.status).toBe(200);
  });

  it('keeps the settings of two workspaces apart', async () => {
    await t.call('PUT', '/settings', {
      session: t.sessions.ownerB,
      body: settingsBody({ weekday: 5 }),
    });
    const inA = await t.inA((ctx) =>
      ctx.db
        .select()
        .from(schema.digestSettings)
        .where(eq(schema.digestSettings.userId, t.bed.users.ownerB.id)),
    );
    expect(inA).toEqual([]);
    const inB = await t.inA(
      (ctx) =>
        ctx.db
          .select()
          .from(schema.digestSettings)
          .where(eq(schema.digestSettings.userId, t.bed.users.ownerB.id)),
      t.bed.workspaces.b,
    );
    expect(inB).toHaveLength(1);
  });
});

describe('POST /digest/probe', () => {
  it('sends the person the brief as it looks now – only to their own address, and it is no run', async () => {
    t.feed.items = [item('2046', { severity: 'urgent' })];
    t.bed.clock.advance(120_000);
    const response = await t.call('POST', '/probe', { session: t.sessions.owner });
    expect(await readJson(response)).toEqual({ queued: true });
    expect(t.bed.mailer.sent).toEqual([]);
    await t.bed.settle();
    expect(t.bed.mailer.sent).toHaveLength(1);
    const [mail] = t.bed.mailer.sent;
    expect(mail?.to).toBe(OWNER_MAIL);
    expect(mail?.subject).toBe('BillJack: 1 offener Punkt');
    expect(mail?.text).toContain('Probe-Mail');
    expect(mail?.html).toContain('Probe-Mail');
    for (const secret of SECRETS) expect(mail?.text).not.toContain(secret);
    expect(await runsOf(t, t.bed.users.owner, 'all')).toEqual([]);
  });

  it('allows one probe a minute: the second answers 429 with the wait', async () => {
    t.bed.clock.advance(120_000);
    expect((await t.call('POST', '/probe', { session: t.sessions.member })).status).toBe(200);
    const error = await errorOf(await t.call('POST', '/probe', { session: t.sessions.member }));
    expect(error).toEqual({
      status: 429,
      code: 'RATE_LIMITED',
      details: { retryAfterSeconds: 60 },
    });
    t.bed.clock.advance(61_000);
    expect((await t.call('POST', '/probe', { session: t.sessions.member })).status).toBe(200);
    // another person has their own minute
    expect((await t.call('POST', '/probe', { session: t.sessions.readonly })).status).toBe(200);
    await t.bed.settle();
    expect(t.bed.mailer.sent.map((mail) => mail.to).sort()).toEqual([
      'member@billjack.example',
      'member@billjack.example',
      'readonly@billjack.example',
    ]);
  });

  it('answers 401 without a session and 409 when there is no mail server', async () => {
    expect((await t.call('POST', '/probe')).status).toBe(401);
    const error = await errorOf(
      await noMail.call('POST', '/probe', { session: noMail.sessions.owner }),
    );
    expect(error).toEqual({ status: 409, code: 'DIGEST_MAIL_UNAVAILABLE', details: undefined });
    expect(noMail.bed.mailer.sent).toEqual([]);
  });

  it('shows the person only what their role sees', async () => {
    t.bed.clock.advance(120_000);
    t.feed.items = [item('2047')];
    t.feed.writerItems = [item('9001', { title: 'Beleg geheim', kind: 'receipts_unpaid' })];
    await t.call('PUT', '/settings', {
      session: t.sessions.readonly,
      body: settingsBody({ withAmounts: true }),
    });
    await t.call('POST', '/probe', { session: t.sessions.readonly });
    await t.bed.settle();
    const [mail] = t.bed.mailer.sent;
    expect(mail?.subject).toBe('BillJack: 1 offener Punkt');
    expect(mail?.text).toContain('RE-2047');
    expect(mail?.text).not.toContain('Beleg geheim');
  });
});

describe('no route of the module is open to an API token', () => {
  it('every route needs a session and a workspace and carries no token scope', () => {
    const routes = listRoutes(t.module.routes ?? { routes: [] });
    expect(routes.map((route) => `${route.method} ${route.path}`).sort()).toEqual([
      'GET /settings',
      'POST /probe',
      'PUT /settings',
    ]);
    for (const route of routes) {
      expect(route.access).toEqual({ kind: 'workspace', permission: 'read' });
    }
  });
});

describe('the weekly brief', () => {
  it('sends on the chosen weekday only, once per week', async () => {
    await setUp(t, t.bed.users.owner, { weekday: 1 });
    t.feed.items = [item('2046', { severity: 'urgent' }), item('2047')];
    await t.runPlan('2027-03-09'); // a Tuesday
    expect(t.bed.mailer.sent).toEqual([]);
    expect(await runsOf(t, t.bed.users.owner, ['2027-W10'])).toEqual([]);

    await t.runPlan('2027-03-15'); // the Monday of week 11
    expect(t.bed.mailer.sent).toHaveLength(1);
    const [mail] = t.bed.mailer.sent;
    expect(mail?.to).toBe(OWNER_MAIL);
    expect(mail?.subject).toBe('BillJack: 2 offene Punkte');
    expect(mail?.text).toContain('https://billjack.example/invoices/2046');
    expect(mail?.html).toContain('<a href="https://billjack.example/invoices/2046">');
    expect(await runsOf(t, t.bed.users.owner, ['2027-W11'])).toEqual([
      { period: '2027-W11', status: 'sent', failure: null, points: 2, attempts: 1 },
    ]);

    // a second run of the plan, and a second send job for the same week, send nothing
    await t.runPlan('2027-03-15');
    await t.runSend(t.bed.users.owner.id, '2027-W11');
    expect(t.bed.mailer.sent).toHaveLength(1);
    expect(await runsOf(t, t.bed.users.owner, ['2027-W11'])).toHaveLength(1);

    // the next Monday is the next brief
    await t.runPlan('2027-03-22');
    expect(t.bed.mailer.sent).toHaveLength(2);
    expect(
      (await runsOf(t, t.bed.users.owner, ['2027-W11', '2027-W12'])).map((run) => run.period),
    ).toEqual(['2027-W11', '2027-W12']);
  });

  it('sends nothing twice when two send jobs run at the same time', async () => {
    await setUp(t, t.bed.users.owner, { weekday: 1 });
    t.feed.items = [item('2046')];
    t.setDay('2027-03-29');
    const send = () =>
      t.inA((ctx) =>
        sendDigest(ctx, () => t.sources, { userId: t.bed.users.owner.id, period: '2027-W13' }),
      );
    await Promise.all([send(), send(), send()]);
    expect(t.bed.mailer.sent).toHaveLength(1);
    expect(await runsOf(t, t.bed.users.owner, ['2027-W13'])).toHaveLength(1);
  });

  it('names the week of the turn of the year after ISO 8601 (1 January 2027 belongs to 2026-W53)', async () => {
    await setUp(t, t.bed.users.owner, { weekday: 5 });
    t.feed.items = [item('2046')];
    await t.runPlan('2027-01-01'); // a Friday and a public holiday: a reminder is not a deadline
    expect(await runsOf(t, t.bed.users.owner, ['2026-W53'])).toMatchObject([
      { period: '2026-W53', status: 'sent' },
    ]);
    expect(t.bed.mailer.sent).toHaveLength(1);
  });

  it('without amounts the mail names counts and deadlines only – no title of an entry (also in the HTML)', async () => {
    await setUp(t, t.bed.users.owner, { weekday: 1, withAmounts: false });
    t.feed.items = [
      item('2046', { dueDate: '2027-04-20', title: 'Rechnung RE-2046 – Holzwerk GmbH' }),
      item('2047', { dueDate: '2027-04-25' }),
    ];
    await t.runPlan('2027-05-10');
    const [mail] = t.bed.mailer.sent;
    expect(mail?.text).toContain('2 überfällige Rechnungen – fällig seit 20.04.2027');
    for (const secret of SECRETS) {
      expect(mail?.text, secret).not.toContain(secret);
      expect(mail?.html, secret).not.toContain(secret);
      expect(mail?.subject, secret).not.toContain(secret);
    }
  });

  it('with amounts the mail names the titles as the worklist shows them – the subject stays neutral', async () => {
    await setUp(t, t.bed.users.owner, { weekday: 1, withAmounts: true });
    t.feed.items = [item('2046', { title: 'Rechnung RE-2046 ist überfällig' })];
    await t.runPlan('2027-05-17');
    const [mail] = t.bed.mailer.sent;
    expect(mail?.text).toContain('Rechnung RE-2046 ist überfällig');
    expect(mail?.subject).toBe('BillJack: 1 offener Punkt');
  });

  it('keeps names, addresses and titles out of the log and of the events', async () => {
    await setUp(t, t.bed.users.owner, { weekday: 1, withAmounts: true });
    t.feed.items = [item('2046')];
    await t.runPlan('2027-05-24');
    const log = t.bed.logLines.join('\n');
    for (const secret of [...SECRETS, OWNER_MAIL]) expect(log, secret).not.toContain(secret);
    const events = await t.inA((ctx) =>
      ctx.db
        .select()
        .from(schema.outboxEvents)
        .where(sql`${schema.outboxEvents.type} like 'digest.%'`),
    );
    expect(events.length).toBeGreaterThan(0);
    const text = JSON.stringify(events.map((event) => [event.payload, event.summary, event.diff]));
    for (const secret of [...SECRETS, '@']) expect(text, secret).not.toContain(secret);
    expect(
      events.find(
        (event) =>
          event.type === 'digest.sent' && JSON.stringify(event.payload).includes('2027-W21'),
      )?.payload,
    ).toEqual({
      userId: t.bed.users.owner.id,
      period: '2027-W21',
      points: 1,
    });
  });

  it('shows each person only what their role may see', async () => {
    for (const user of [t.bed.users.owner, t.bed.users.member, t.bed.users.readonly]) {
      await setUp(t, user, { weekday: 1, withAmounts: true });
    }
    t.feed.items = [item('2047')];
    t.feed.writerItems = [item('9001', { title: 'Beleg geheim', kind: 'receipts_unpaid' })];
    await t.runPlan('2027-05-31');
    const byRecipient = new Map(t.bed.mailer.sent.map((mail) => [mail.to, mail]));
    expect([...byRecipient.keys()].sort()).toEqual([
      'member@billjack.example',
      OWNER_MAIL,
      'readonly@billjack.example',
    ]);
    expect(byRecipient.get(OWNER_MAIL)?.text).toContain('Beleg geheim');
    expect(byRecipient.get('member@billjack.example')?.text).toContain('Beleg geheim');
    expect(byRecipient.get('readonly@billjack.example')?.text).not.toContain('Beleg geheim');
    expect(byRecipient.get('readonly@billjack.example')?.subject).toBe('BillJack: 1 offener Punkt');
    expect(byRecipient.get(OWNER_MAIL)?.subject).toBe('BillJack: 2 offene Punkte');
  });
});

describe('an empty week', () => {
  it('sends nothing and records "skipped" – unless an empty week is wanted', async () => {
    await setUp(t, t.bed.users.owner, { weekday: 1, sendEmpty: false });
    await setUp(t, t.bed.users.member, { weekday: 1, sendEmpty: true });
    await t.runPlan('2027-06-14');
    expect(t.bed.mailer.sent).toHaveLength(1);
    expect(t.bed.mailer.sent[0]).toMatchObject({
      to: 'member@billjack.example',
      subject: 'BillJack: nichts zu erledigen',
    });
    expect(await runsOf(t, t.bed.users.owner, ['2027-W24'])).toEqual([
      { period: '2027-W24', status: 'skipped_empty', failure: null, points: 0, attempts: 1 },
    ]);
    expect(await runsOf(t, t.bed.users.member, ['2027-W24'])).toEqual([
      { period: '2027-W24', status: 'sent', failure: null, points: 0, attempts: 1 },
    ]);
    // entries that appear later in the same week do not resend: the week is done
    t.feed.items = [item('2046')];
    await t.runSend(t.bed.users.owner.id, '2027-W24');
    expect(t.bed.mailer.sent).toHaveLength(1);
  });
});

describe('a mail server that does not take the mail', () => {
  it('records "failed", raises digest.failed, shows the person an entry on their worklist and tries again the next day', async () => {
    await setUp(t, t.bed.users.owner, { weekday: 1 });
    t.feed.items = [item('2046')];
    const send = vi
      .spyOn(t.bed.mailer, 'send')
      .mockRejectedValue(new Error('550 mailbox owner@billjack.example refused'));
    await t.runPlan('2027-06-21');
    expect(t.bed.mailer.sent).toEqual([]);
    expect(await runsOf(t, t.bed.users.owner, ['2027-W25'])).toEqual([
      {
        period: '2027-W25',
        status: 'failed',
        failure: 'delivery_failed',
        points: null,
        attempts: 1,
      },
    ]);
    const failed = await t.inA((ctx) =>
      ctx.db
        .select()
        .from(schema.outboxEvents)
        .where(eq(schema.outboxEvents.type, 'digest.failed')),
    );
    expect(failed.map((event) => event.payload)).toContainEqual({
      userId: t.bed.users.owner.id,
      period: '2027-W25',
      failure: 'delivery_failed',
    });
    // the error text with the address stays out of the log, the events and the run
    expect(t.bed.logLines.join('\n')).not.toContain(OWNER_MAIL);
    expect(JSON.stringify(failed)).not.toContain('refused');

    // the worklist of the person has the entry; somebody else's has not
    const entries = await t.inA(async (ctx) => ({
      owner: await failedDigestItems.load(
        readingAs(ctx, { userId: t.bed.users.owner.id, role: 'owner' }),
      ),
      member: await failedDigestItems.load(
        readingAs(ctx, { userId: t.bed.users.member.id, role: 'member' }),
      ),
    }));
    expect(entries.member).toEqual([]);
    expect(entries.owner).toEqual([
      {
        key: 'digest.failed:2027-W25',
        kind: 'digest_failed',
        severity: 'warning',
        title: 'Wochenbrief konnte nicht gesendet werden',
        detail:
          'Der Mailserver hat die Nachricht nicht angenommen. BillJack versucht es morgen erneut.',
        href: '/profile/notifications',
      },
    ]);

    // the next day the server is back: the brief goes out, as the second attempt – and names
    // the failure itself (its own entry on the worklist) besides the one entry of the feed
    send.mockRestore();
    await t.runPlan('2027-06-22');
    expect(t.bed.mailer.sent).toHaveLength(1);
    expect(t.bed.mailer.sent[0]?.text).toContain('Der Wochenbrief konnte nicht gesendet werden');
    expect(await runsOf(t, t.bed.users.owner, ['2027-W25'])).toEqual([
      { period: '2027-W25', status: 'sent', failure: null, points: 2, attempts: 2 },
    ]);
    const after = await t.inA((ctx) =>
      failedDigestItems.load(readingAs(ctx, { userId: t.bed.users.owner.id, role: 'owner' })),
    );
    expect(after).toEqual([]);
  });

  it('gives up after the last attempt and keeps the failure visible', async () => {
    await setUp(t, t.bed.users.owner, { weekday: 1 });
    t.feed.items = [item('2046')];
    const send = vi.spyOn(t.bed.mailer, 'send').mockRejectedValue(new Error('down'));
    for (const day of ['2027-06-28', '2027-06-29', '2027-06-30', '2027-07-01', '2027-07-02']) {
      await t.runPlan(day);
    }
    expect(send).toHaveBeenCalledTimes(MAX_DIGEST_ATTEMPTS);
    expect(await runsOf(t, t.bed.users.owner, ['2027-W26'])).toEqual([
      {
        period: '2027-W26',
        status: 'failed',
        failure: 'delivery_failed',
        points: null,
        attempts: MAX_DIGEST_ATTEMPTS,
      },
    ]);
    const entries = await t.inA((ctx) =>
      failedDigestItems.load(readingAs(ctx, { userId: t.bed.users.owner.id, role: 'owner' })),
    );
    expect(entries[0]?.detail).toBe('Der Mailserver hat die Nachricht mehrfach nicht angenommen.');
  });

  it('shows no entry for a person who switched the brief off', async () => {
    await setUp(t, t.bed.users.member, { weekday: 1 });
    vi.spyOn(t.bed.mailer, 'send').mockRejectedValue(new Error('down'));
    t.feed.items = [item('2046')];
    await t.runPlan('2027-07-05');
    await setUp(t, t.bed.users.member, { enabled: false });
    const entries = await t.inA((ctx) =>
      failedDigestItems.load(readingAs(ctx, { userId: t.bed.users.member.id, role: 'member' })),
    );
    expect(entries).toEqual([]);
  });
});

describe('an instance without mail server', () => {
  it('records "failed – mail unavailable" and sends nothing', async () => {
    await setUp(noMail, noMail.bed.users.owner, { weekday: 1 });
    noMail.feed.items = [item('2046')];
    await noMail.runPlan('2027-03-08');
    expect(noMail.bed.mailer.sent).toEqual([]);
    expect(await runsOf(noMail, noMail.bed.users.owner, 'all')).toEqual([
      {
        period: '2027-W10',
        status: 'failed',
        failure: 'mail_unavailable',
        points: null,
        attempts: 1,
      },
    ]);
    const entries = await noMail.inA((ctx) =>
      failedDigestItems.load(readingAs(ctx, { userId: noMail.bed.users.owner.id, role: 'owner' })),
    );
    expect(entries[0]?.detail).toBe('Auf diesem Server ist kein Mailversand eingerichtet.');
  });
});

describe('people who must get nothing', () => {
  it('a locked person gets no mail and no run – even when the job was queued before the lock', async () => {
    await setUp(t, t.bed.users.owner, { weekday: 1 });
    await setUp(t, t.bed.users.member, { weekday: 1 });
    t.feed.items = [item('2046')];
    await t.bed.runtime.db
      .update(schema.users)
      .set({ disabledAt: new Date('2027-07-01T00:00:00Z') })
      .where(eq(schema.users.id, t.bed.users.member.id));
    try {
      await t.runPlan('2027-07-12');
      expect(t.bed.mailer.sent.map((mail) => mail.to)).toEqual([OWNER_MAIL]);
      expect(await runsOf(t, t.bed.users.member, ['2027-W28'])).toEqual([]);
      await t.runSend(t.bed.users.member.id, '2027-W28');
      expect(t.bed.mailer.sent).toHaveLength(1);
      expect(await runsOf(t, t.bed.users.member, ['2027-W28'])).toEqual([]);
    } finally {
      await t.bed.runtime.db
        .update(schema.users)
        .set({ disabledAt: null })
        .where(eq(schema.users.id, t.bed.users.member.id));
    }
  });

  it('a person who was removed from the workspace gets nothing', async () => {
    await setUp(t, t.bed.users.readonly, { weekday: 1 });
    t.feed.items = [item('2046')];
    await t.bed.runtime.db
      .delete(schema.workspaceMembers)
      .where(
        and(
          eq(schema.workspaceMembers.workspaceId, t.bed.workspaces.a.id),
          eq(schema.workspaceMembers.userId, t.bed.users.readonly.id),
        ),
      );
    try {
      await t.runPlan('2027-07-19');
      expect(t.bed.mailer.sent).toEqual([]);
      expect(await runsOf(t, t.bed.users.readonly, ['2027-W29'])).toEqual([]);
    } finally {
      await t.bed.runtime.db.insert(schema.workspaceMembers).values({
        workspaceId: t.bed.workspaces.a.id,
        userId: t.bed.users.readonly.id,
        role: 'readonly',
      });
    }
  });

  it('a switched-off brief is not sent, even when its job was queued while it was on', async () => {
    await setUp(t, t.bed.users.owner, { weekday: 1, enabled: false });
    t.feed.items = [item('2046')];
    await t.runSend(t.bed.users.owner.id, '2027-W30');
    expect(t.bed.mailer.sent).toEqual([]);
    expect(await runsOf(t, t.bed.users.owner, ['2027-W30'])).toEqual([]);
  });
});

describe('another workspace', () => {
  it('plans and sends for the people of its own workspace only', async () => {
    await setUp(t, t.bed.users.owner, { weekday: 1 }, t.bed.workspaces.a);
    await setUp(t, t.bed.users.ownerB, { weekday: 1 }, t.bed.workspaces.b);
    t.feed.items = [item('2046')];
    await t.runPlan('2027-08-02', t.bed.workspaces.b);
    expect(t.bed.mailer.sent.map((mail) => mail.to)).toEqual(['ownerb@billjack.example']);
    expect(await runsOf(t, t.bed.users.owner, ['2027-W31'], t.bed.workspaces.a)).toEqual([]);
    expect(await runsOf(t, t.bed.users.ownerB, 'all', t.bed.workspaces.b)).toHaveLength(1);
    expect(await runsOf(t, t.bed.users.ownerB, 'all', t.bed.workspaces.a)).toEqual([]);
    // a send job for a person who is no member of the workspace does nothing
    await t.runSend(t.bed.users.ownerB.id, '2027-W31', t.bed.workspaces.a);
    expect(t.bed.mailer.sent).toHaveLength(1);
  });

  it('a locked workspace sends nothing', async () => {
    await t.bed.runtime.db.insert(schema.workspaceMembers).values({
      workspaceId: t.bed.workspaces.locked.id,
      userId: t.bed.users.ownerB.id,
      role: 'member',
    });
    await setUp(t, t.bed.users.owner, { weekday: 1 }, t.bed.workspaces.locked);
    await t.runPlan('2027-08-09', t.bed.workspaces.locked);
    expect(t.bed.mailer.sent).toEqual([]);
    expect(await runsOf(t, t.bed.users.owner, 'all', t.bed.workspaces.locked)).toEqual([]);
  });
});

// Last: it moves the clock to 2028, which would put its runs after those of every later test.
describe('the monthly brief', () => {
  it('is due on the first working day of the month – a public holiday on the 1st moves it', async () => {
    await setUp(t, t.bed.users.owner, { cadence: 'monthly', weekday: 4 });
    t.feed.items = [item('2046')];
    await t.runPlan('2027-06-01'); // a Tuesday, but the 1st of a month with a working day: due
    expect(t.bed.mailer.sent).toHaveLength(1);
    await t.runPlan('2027-06-02');
    expect(t.bed.mailer.sent).toHaveLength(1);
    await t.runPlan('2028-05-01'); // Labour Day: not due
    expect(t.bed.mailer.sent).toHaveLength(1);
    await t.runPlan('2028-05-02');
    expect(t.bed.mailer.sent).toHaveLength(2);
    expect(
      (await runsOf(t, t.bed.users.owner, ['2027-06', '2028-05'])).map((run) => run.period),
    ).toEqual(['2027-06', '2028-05']);
  });
});
