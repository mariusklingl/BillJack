// `/api/v1/recurring` against a real PostgreSQL: access (401, 403, 404 across workspaces),
// validation, the template's life (create, change, pause, resume, end), the list with its tabs and
// the monthly value, the preview of the next dates and "Jetzt erzeugen".
import {
  recurringAttentionResponseSchema,
  recurringListResponseSchema,
  recurringRunListResponseSchema,
  recurringRunSchema,
  recurringSummarySchema,
  recurringTemplateSchema,
  type RecurringTemplate,
} from '@billjack/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runDueDates } from './runner.ts';
import {
  createContact,
  createTemplate,
  invoicesOf,
  setUpCompany,
  startRecurringBed,
  templateInput,
  type RecurringBed,
} from './testing.ts';

let t: RecurringBed;
let contact: string;
let contactB: string;

beforeAll(async () => {
  t = await startRecurringBed();
  await setUpCompany(t, t.bed.workspaces.a);
  contact = await createContact(t, t.bed.workspaces.a);
  contactB = await createContact(t, t.bed.workspaces.b, null, 'Kanzlei Nordstern');
  t.setDay('2027-03-05');
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const owner = () => t.sessions.owner;
const unknownId = '01939f6e-0000-7000-8000-0000000000aa';

async function json<T>(response: Response, status: number, schema: { parse(v: unknown): T }) {
  expect(response.status, await response.clone().text()).toBe(status);
  return schema.parse(await response.json());
}

async function errorOf(response: Response, status: number) {
  expect(response.status, await response.clone().text()).toBe(status);
  const body = (await response.json()) as {
    error: { code: string; details?: { issues?: { path: string }[] } };
  };
  return body.error;
}

describe('access', () => {
  let template: RecurringTemplate;
  let runId: string;

  beforeAll(async () => {
    template = await createTemplate(
      t,
      templateInput(contact, {
        automation: 'remind',
        schedule: { ...templateInput(contact).schedule, startDate: '2027-03-05' },
      }),
    );
    const run = await json(
      await t.call('POST', `/${template.id}/generate`, { session: owner() }),
      201,
      recurringRunSchema,
    );
    runId = run.id;
  });

  const reads = () => [
    ['GET', ''],
    ['GET', '/summary'],
    ['GET', '/attention'],
    ['GET', `/${template.id}`],
    ['GET', `/${template.id}/runs`],
  ];
  const writes = () => [
    ['POST', '', templateInput(contact)],
    ['PUT', `/${template.id}`, { ...templateInput(contact), revision: 1 }],
    ['POST', `/${template.id}/pause`],
    ['POST', `/${template.id}/resume`],
    ['POST', `/${template.id}/end`],
    ['POST', `/${template.id}/generate`],
    ['POST', `/runs/${runId}/generate`],
    ['POST', `/runs/${runId}/skip`],
    ['POST', `/runs/${runId}/acknowledge`],
  ];

  it('without a session: 401 everywhere', async () => {
    for (const [method, path, body] of [...reads(), ...writes()]) {
      const response = await t.call(method as string, path as string, { body });
      expect(response.status, `${method as string} ${path as string}`).toBe(401);
    }
  });

  it('read-only members read but never write (403)', async () => {
    for (const [method, path] of reads()) {
      const response = await t.call(method as string, path as string, {
        session: t.sessions.readonly,
      });
      expect(response.status, `${method as string} ${path as string}`).toBe(200);
    }
    for (const [method, path, body] of writes()) {
      const response = await t.call(method as string, path as string, {
        session: t.sessions.readonly,
        body,
      });
      expect(response.status, `${method as string} ${path as string}`).toBe(403);
    }
  });

  it('another workspace sees nothing of it (404) and lists nothing', async () => {
    for (const [method, path, body] of [...reads().slice(3), ...writes().slice(1)]) {
      const response = await t.call(method as string, path as string, {
        session: t.sessions.ownerB,
        body,
      });
      expect(response.status, `${method as string} ${path as string}`).toBe(404);
    }
    const list = await json(
      await t.call('GET', '', { session: t.sessions.ownerB }),
      200,
      recurringListResponseSchema,
    );
    expect(list.items).toEqual([]);
    const attention = await json(
      await t.call('GET', '/attention', { session: t.sessions.ownerB }),
      200,
      recurringAttentionResponseSchema,
    );
    expect(attention.items).toEqual([]);
  });

  it('a member writes', async () => {
    const response = await t.call('POST', `/${template.id}/pause`, { session: t.sessions.member });
    expect(response.status).toBe(200);
  });
});

describe('validation', () => {
  it('malformed input: 400 with the path', async () => {
    const bad = templateInput(contact, {
      schedule: { ...templateInput(contact).schedule, intervalUnit: 'week' },
    });
    const error = await errorOf(await t.call('POST', '', { session: owner(), body: bad }), 400);
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.details?.issues?.map((issue) => issue.path)).toContain(
      'schedule.servicePeriodRule',
    );
    const notAnId = await t.call('GET', '/not-an-id', { session: owner() });
    expect(notAnId.status).toBe(400);
  });

  it('a contact of another workspace is unknown here', async () => {
    const error = await errorOf(
      await t.call('POST', '', { session: owner(), body: templateInput(contactB) }),
      400,
    );
    expect(error.details?.issues?.map((issue) => issue.path)).toEqual(['contactId']);
  });

  it('an end date already passed leaves no date: 400 at the end date', async () => {
    const input = templateInput(contact, {
      schedule: {
        ...templateInput(contact).schedule,
        startDate: '2027-01-10',
        endDate: '2027-02-28',
      },
    });
    const error = await errorOf(await t.call('POST', '', { session: owner(), body: input }), 400);
    expect(error.details?.issues?.map((issue) => issue.path)).toEqual(['schedule.endDate']);
  });

  it('unknown IDs: 404', async () => {
    expect((await t.call('GET', `/${unknownId}`, { session: owner() })).status).toBe(404);
    expect((await t.call('POST', `/runs/${unknownId}/skip`, { session: owner() })).status).toBe(
      404,
    );
  });
});

describe('the template', () => {
  it('created: next date, preview of the next six, amounts and monthly value', async () => {
    const template = await createTemplate(
      t,
      templateInput(contact, {
        schedule: {
          intervalCount: 3,
          intervalUnit: 'month',
          startDate: '2026-11-30',
          endDate: null,
          servicePeriodRule: 'calendar_month',
        },
      }),
    );
    expect(template).toMatchObject({
      status: 'active',
      revision: 1,
      automation: 'draft',
      grossCents: 5999,
      monthlyCents: 2000,
      nextRunDate: '2027-05-30',
      lastPeriodStart: null,
    });
    expect(template.upcoming.map((occurrence) => occurrence.date)).toEqual([
      '2027-05-30',
      '2027-08-30',
      '2027-11-30',
      '2028-02-29',
      '2028-05-30',
      '2028-08-30',
    ]);
    // Quarterly with "calendar month" covers the three months of the quarter.
    expect(template.upcoming[0]).toEqual({
      date: '2027-05-30',
      servicePeriodStart: '2027-05-01',
      servicePeriodEnd: '2027-07-31',
    });
  });

  it('changed with the right revision; a stale revision: 409', async () => {
    const template = await createTemplate(t, templateInput(contact));
    const changed = await json(
      await t.call('PUT', `/${template.id}`, {
        session: owner(),
        body: {
          ...templateInput(contact, {
            automation: 'finalize',
            schedule: { ...templateInput(contact).schedule, startDate: '2027-04-15' },
          }),
          revision: template.revision,
        },
      }),
      200,
      recurringTemplateSchema,
    );
    expect(changed).toMatchObject({
      revision: 2,
      automation: 'finalize',
      nextRunDate: '2027-04-15',
    });
    const stale = await errorOf(
      await t.call('PUT', `/${template.id}`, {
        session: owner(),
        body: { ...templateInput(contact), revision: template.revision },
      }),
      409,
    );
    expect(stale.code).toBe('RECURRING_TEMPLATE_STALE');
  });

  it('paused, resumed, ended – and ended stays ended', async () => {
    const template = await createTemplate(t, templateInput(contact));
    const paused = await json(
      await t.call('POST', `/${template.id}/pause`, { session: owner() }),
      200,
      recurringTemplateSchema,
    );
    // The planned date stays visible; resuming recomputes it from today.
    expect(paused).toMatchObject({ status: 'paused', upcoming: [] });
    const again = await errorOf(
      await t.call('POST', `/${template.id}/pause`, { session: owner() }),
      409,
    );
    expect(again.code).toBe('RECURRING_TEMPLATE_STATUS');
    const resumed = await json(
      await t.call('POST', `/${template.id}/resume`, { session: owner() }),
      200,
      recurringTemplateSchema,
    );
    expect(resumed).toMatchObject({ status: 'active', nextRunDate: '2027-03-31' });
    const ended = await json(
      await t.call('POST', `/${template.id}/end`, { session: owner() }),
      200,
      recurringTemplateSchema,
    );
    expect(ended).toMatchObject({ status: 'ended', nextRunDate: null });
    for (const path of ['/pause', '/resume', '/end', '/generate']) {
      const error = await errorOf(
        await t.call('POST', `/${template.id}${path}`, { session: owner() }),
        409,
      );
      expect(error.code, path).toBe('RECURRING_TEMPLATE_ENDED');
    }
    const edit = await errorOf(
      await t.call('PUT', `/${template.id}`, {
        session: owner(),
        body: { ...templateInput(contact), revision: ended.revision },
      }),
      409,
    );
    expect(edit.code).toBe('RECURRING_TEMPLATE_ENDED');
  });

  it('"Jetzt erzeugen": a draft for the next date, the schedule moves on', async () => {
    const template = await createTemplate(
      t,
      templateInput(contact, {
        automation: 'finalize_and_send',
        schedule: { ...templateInput(contact).schedule, startDate: '2027-03-20' },
      }),
    );
    const run = await json(
      await t.call('POST', `/${template.id}/generate`, { session: owner() }),
      201,
      recurringRunSchema,
    );
    // Whatever the stage, what a person starts ends as a draft.
    expect(run).toMatchObject({
      periodStart: '2027-03-20',
      status: 'created',
      outcome: 'draft',
      trigger: 'manual',
      caughtUp: false,
      invoiceStatus: 'draft',
      invoiceNumber: null,
    });
    const [invoice] = await invoicesOf(t, template.id);
    expect(invoice?.id).toBe(run.invoiceId);
    const after = await json(
      await t.call('GET', `/${template.id}`, { session: owner() }),
      200,
      recurringTemplateSchema,
    );
    expect(after.nextRunDate).toBe('2027-04-20');
    const runs = await json(
      await t.call('GET', `/${template.id}/runs`, { session: owner() }),
      200,
      recurringRunListResponseSchema,
    );
    expect(runs.items.map((item) => item.id)).toEqual([run.id]);
    // A created run is neither generated nor skipped again.
    for (const path of ['generate', 'skip']) {
      const error = await errorOf(
        await t.call('POST', `/runs/${run.id}/${path}`, { session: owner() }),
        409,
      );
      expect(error.code).toBe('RECURRING_RUN_NOT_OPEN');
    }
  });

  it('a waiting date can be skipped; acknowledging needs a created run', async () => {
    const template = await createTemplate(
      t,
      templateInput(contact, {
        automation: 'remind',
        schedule: { ...templateInput(contact).schedule, startDate: '2027-03-05' },
      }),
    );
    const run = await json(
      await t.call('POST', `/${template.id}/generate`, { session: owner() }),
      201,
      recurringRunSchema,
    );
    const runs = await json(
      await t.call('GET', `/${template.id}/runs`, { session: owner() }),
      200,
      recurringRunListResponseSchema,
    );
    expect(runs.items[0]?.id).toBe(run.id);
    // The next one waits: let the job claim it.
    t.setDay('2027-04-05');
    await t.inA((ctx) => runDueDates(ctx, t.deps, template.id));
    const waiting = (
      await json(
        await t.call('GET', `/${template.id}/runs`, { session: owner() }),
        200,
        recurringRunListResponseSchema,
      )
    ).items[0];
    expect(waiting).toMatchObject({ periodStart: '2027-04-05', status: 'due' });
    const notDone = await errorOf(
      await t.call('POST', `/runs/${waiting?.id ?? ''}/acknowledge`, { session: owner() }),
      409,
    );
    expect(notDone.code).toBe('RECURRING_RUN_NOT_DONE');
    const skipped = await json(
      await t.call('POST', `/runs/${waiting?.id ?? ''}/skip`, { session: owner() }),
      200,
      recurringRunSchema,
    );
    expect(skipped).toMatchObject({ status: 'skipped', invoiceId: null });
    t.setDay('2027-03-05');
  });
});

describe('the list', () => {
  it('tabs, search, summary with the monthly value of the active templates', async () => {
    const other = await createContact(t, t.bed.workspaces.a, null, 'Atelier Seewind');
    const yearly = await createTemplate(
      t,
      templateInput(other, {
        content: { ...templateInput(other).content, subject: 'Wartungsvertrag Jahrespauschale' },
        schedule: {
          intervalCount: 1,
          intervalUnit: 'year',
          startDate: '2027-06-01',
          endDate: null,
          servicePeriodRule: 'none',
        },
      }),
    );
    const found = await json(
      await t.call('GET', '?q=wartungsvertrag', { session: owner() }),
      200,
      recurringListResponseSchema,
    );
    expect(found.items.map((item) => item.id)).toEqual([yearly.id]);
    expect(found.items[0]).toMatchObject({
      recipientName: 'Alter Name aus dem Editor',
      grossCents: 5999,
      monthlyCents: 500,
      nextRunDate: '2027-06-01',
      intervalUnit: 'year',
    });
    const byContact = await json(
      await t.call('GET', `?contactId=${other}`, { session: owner() }),
      200,
      recurringListResponseSchema,
    );
    expect(byContact.items).toHaveLength(1);
    const ended = await json(
      await t.call('GET', '?tab=ended', { session: owner() }),
      200,
      recurringListResponseSchema,
    );
    expect(ended.items.every((item) => item.status === 'ended')).toBe(true);
    const summary = await json(
      await t.call('GET', `/summary?contactId=${other}`, { session: owner() }),
      200,
      recurringSummarySchema,
    );
    expect(summary).toEqual({
      counts: { all: 1, active: 1, paused: 0, due: 0, ended: 0 },
      monthlyCents: 500,
    });
  });

  it('pages with a cursor, every template once', async () => {
    const first = await json(
      await t.call('GET', '?limit=2', { session: owner() }),
      200,
      recurringListResponseSchema,
    );
    const seen = first.items.map((item) => item.id);
    let cursor = first.nextCursor;
    while (cursor) {
      const page = await json(
        await t.call('GET', `?limit=2&cursor=${encodeURIComponent(cursor)}`, { session: owner() }),
        200,
        recurringListResponseSchema,
      );
      seen.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor;
    }
    const all = await json(
      await t.call('GET', '?limit=100', { session: owner() }),
      200,
      recurringListResponseSchema,
    );
    expect(seen).toEqual(all.items.map((item) => item.id));
    expect(new Set(seen).size).toBe(seen.length);
  });
});
