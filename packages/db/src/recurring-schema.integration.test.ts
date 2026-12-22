// Integration test against a real PostgreSQL (Testcontainers): what the database itself
// guarantees for recurring invoices – a date of a template is billed at most once (R-ABO-05), a
// run keeps its template and date and, once done, only its acknowledgement changes; a run points
// only to the invoice created for exactly its template and date; an ended template never changes
// (R-ABO-08); nothing is deleted; one workspace never reaches another one's rows.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from './id.ts';
import { startTestDatabase, type TestDatabase } from './testing/index.ts';

let database: TestDatabase;
let app: pg.Client;

const workspaceA = uuidv7();
const workspaceB = uuidv7();
const IMMUTABLE = 'BJ001';
const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';

async function inWorkspace<T>(workspaceId: string, fn: (client: pg.Client) => Promise<T>) {
  await app.query('begin');
  try {
    await app.query("select set_config('app.workspace_id', $1, true)", [workspaceId]);
    const result = await fn(app);
    await app.query('commit');
    return result;
  } catch (error) {
    await app.query('rollback');
    throw error;
  }
}

const run = (workspaceId: string, sql: string, values: unknown[] = []) =>
  inWorkspace(workspaceId, (c) => c.query(sql, values));

async function insertContact(workspaceId: string): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into contacts (id, workspace_id, kind, organization_name, display_name)
     values ($1, $2, 'organization', 'Tischlerei Holzwerk GmbH', 'Tischlerei Holzwerk GmbH')`,
    [id, workspaceId],
  );
  return id;
}

interface TemplateSpec {
  readonly status?: string;
  readonly unit?: string;
  readonly rule?: string;
  readonly nextRunDate?: string | null;
  readonly endDate?: string | null;
  readonly pausedAt?: string | null;
  readonly endedAt?: string | null;
  readonly mailSubject?: string | null;
  readonly mailBody?: string | null;
}

function insertTemplate(
  workspaceId: string,
  contactId: string,
  spec: TemplateSpec = {},
  id = uuidv7(),
): Promise<pg.QueryResult> {
  return run(
    workspaceId,
    `insert into recurring_templates (id, workspace_id, contact_id, status, content, interval_count,
       interval_unit, start_date, end_date, service_period_rule, next_run_date, gross_cents,
       monthly_cents, paused_at, ended_at, mail_subject, mail_body)
     values ($1, $2, $3, $4, '{}'::jsonb, 1, $5, '2027-01-31', $6, $7, $8, 5999, 5999, $9, $10, $11, $12)`,
    [
      id,
      workspaceId,
      contactId,
      spec.status ?? 'active',
      spec.unit ?? 'month',
      spec.endDate ?? null,
      spec.rule ?? 'calendar_month',
      spec.nextRunDate === undefined ? '2027-02-28' : spec.nextRunDate,
      spec.pausedAt ?? null,
      spec.endedAt ?? null,
      spec.mailSubject ?? null,
      spec.mailBody ?? null,
    ],
  );
}

async function template(workspaceId: string, contactId: string, spec: TemplateSpec = {}) {
  const id = uuidv7();
  await insertTemplate(workspaceId, contactId, spec, id);
  return id;
}

function insertRun(
  workspaceId: string,
  templateId: string,
  periodStart: string,
  extra: { status?: string; invoiceId?: string | null } = {},
  id = uuidv7(),
): Promise<pg.QueryResult> {
  return run(
    workspaceId,
    `insert into recurring_runs (id, workspace_id, template_id, period_start, service_period_start,
       service_period_end, status, trigger, invoice_id)
     values ($1, $2, $3, $4, $4, $4, $5, 'schedule', $6)`,
    [id, workspaceId, templateId, periodStart, extra.status ?? 'due', extra.invoiceId ?? null],
  );
}

async function dueRun(workspaceId: string, templateId: string, periodStart: string) {
  const id = uuidv7();
  await insertRun(workspaceId, templateId, periodStart, {}, id);
  return id;
}

/** An invoice draft the invoices module would create for the template and date. */
async function recurringDraft(
  workspaceId: string,
  templateId: string | null,
  periodStart: string | null,
  kind = 'invoice',
): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into invoices (id, workspace_id, kind, subject, recurring_template_id, recurring_period_start)
     values ($1, $2, $3, 'Website-Pflege', $4, $5)`,
    [id, workspaceId, kind, templateId, periodStart],
  );
  return id;
}

const CREATE = `update recurring_runs set status = 'created', outcome = 'draft', invoice_id = $2,
  completed_at = now() where id = $1`;

let contactA: string;
let contactB: string;

beforeAll(async () => {
  database = await startTestDatabase();
  app = new pg.Client({ connectionString: database.appUrl });
  await app.connect();
  await app.query('insert into workspaces (id, name) values ($1, $2), ($3, $4)', [
    workspaceA,
    'Nordlicht Webstudio',
    workspaceB,
    'Petersen Ferienwohnung',
  ]);
  contactA = await insertContact(workspaceA);
  contactB = await insertContact(workspaceB);
}, 120_000);

afterAll(async () => {
  await app?.end();
  await database?.stop();
});

describe('recurring_templates', () => {
  it('has what each status needs – also with NULL', async () => {
    // active needs a next date – or, after its last date, the end date it waits for (R-ABO-08)
    await expect(insertTemplate(workspaceA, contactA, { nextRunDate: null })).rejects.toMatchObject(
      { code: CHECK_VIOLATION },
    );
    await expect(
      insertTemplate(workspaceA, contactA, { nextRunDate: null, endDate: '2027-03-15' }),
    ).resolves.toBeTruthy();
    // paused needs the moment it was paused
    await expect(
      insertTemplate(workspaceA, contactA, { status: 'paused', pausedAt: null }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    // ended needs the moment and no next date
    await expect(
      insertTemplate(workspaceA, contactA, { status: 'ended', nextRunDate: null, endedAt: null }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertTemplate(workspaceA, contactA, {
        status: 'ended',
        nextRunDate: '2027-02-28',
        endedAt: '2027-03-01T00:00:00Z',
      }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertTemplate(workspaceA, contactA, {
        status: 'paused',
        nextRunDate: null,
        pausedAt: '2027-03-01T00:00:00Z',
      }),
    ).resolves.toBeTruthy();
  });

  it('R-ABO-02: month rules only with an interval in months or years', async () => {
    await expect(
      insertTemplate(workspaceA, contactA, { unit: 'week', rule: 'calendar_month' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertTemplate(workspaceA, contactA, { unit: 'week', rule: 'previous_month' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertTemplate(workspaceA, contactA, { unit: 'week', rule: 'run_to_next' }),
    ).resolves.toBeTruthy();
    await expect(
      insertTemplate(workspaceA, contactA, { unit: 'year', rule: 'previous_month' }),
    ).resolves.toBeTruthy();
  });

  it('keeps the next date between start and end; the end not before the start', async () => {
    await expect(
      insertTemplate(workspaceA, contactA, { nextRunDate: '2027-01-30' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertTemplate(workspaceA, contactA, { endDate: '2027-02-15' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertTemplate(workspaceA, contactA, { endDate: '2027-01-30', nextRunDate: '2027-01-31' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('takes its own mail complete or not at all – without a line break in the subject', async () => {
    await expect(
      insertTemplate(workspaceA, contactA, { mailSubject: 'Rechnung', mailBody: null }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertTemplate(workspaceA, contactA, { mailSubject: null, mailBody: 'Guten Tag' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertTemplate(workspaceA, contactA, {
        mailSubject: 'Rechnung\r\nBcc: x@billjack.example',
        mailBody: 'Guten Tag',
      }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertTemplate(workspaceA, contactA, { mailSubject: 'Rechnung', mailBody: 'Guten Tag' }),
    ).resolves.toBeTruthy();
  });

  it('refuses a contact of another workspace', async () => {
    await expect(insertTemplate(workspaceA, contactB)).rejects.toMatchObject({ code: IMMUTABLE });
    const id = await template(workspaceA, contactA);
    await expect(
      run(workspaceA, 'update recurring_templates set contact_id = $2 where id = $1', [
        id,
        contactB,
      ]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('R-ABO-08: an ended template never changes; no template is deleted', async () => {
    const id = await template(workspaceA, contactA);
    await run(
      workspaceA,
      `update recurring_templates set status = 'ended', next_run_date = null, ended_at = now()
       where id = $1`,
      [id],
    );
    await expect(
      run(workspaceA, `update recurring_templates set revision = 2 where id = $1`, [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      run(workspaceA, 'delete from recurring_templates where id = $1', [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(run(workspaceA, 'truncate recurring_templates cascade')).rejects.toThrow();
  });

  it('never moves to another workspace and is invisible there', async () => {
    const id = await template(workspaceA, contactA);
    await expect(
      run(workspaceA, 'update recurring_templates set workspace_id = $2 where id = $1', [
        id,
        workspaceB,
      ]),
    ).rejects.toThrow();
    const rows = await run(workspaceB, 'select id from recurring_templates where id = $1', [id]);
    expect(rows.rowCount).toBe(0);
  });
});

describe('recurring_runs', () => {
  it('R-ABO-05: a date of a template is billed at most once', async () => {
    const id = await template(workspaceA, contactA);
    await dueRun(workspaceA, id, '2027-02-28');
    await expect(insertRun(workspaceA, id, '2027-02-28')).rejects.toMatchObject({
      code: UNIQUE_VIOLATION,
    });
    await expect(insertRun(workspaceA, id, '2027-03-31')).resolves.toBeTruthy();
  });

  it('R-ABO-05: a service period of a template is billed once – also after the schedule changed', async () => {
    const id = await template(workspaceA, contactA);
    const periodRun = async (date: string, start: string | null, end: string | null) => {
      const runId = uuidv7();
      await run(
        workspaceA,
        `insert into recurring_runs (id, workspace_id, template_id, period_start,
           service_period_start, service_period_end, status, trigger)
         values ($1, $2, $3, $4, $5, $6, 'due', 'schedule')`,
        [runId, workspaceA, id, date, start, end],
      );
      return runId;
    };
    const create = async (runId: string, date: string) =>
      run(workspaceA, CREATE, [runId, await recurringDraft(workspaceA, id, date)]);

    // 15.03. bills March; after a change of the rule, 15.04. would bill March again.
    await create(await periodRun('2027-03-15', '2027-03-01', '2027-03-31'), '2027-03-15');
    const again = await periodRun('2027-04-15', '2027-03-01', '2027-03-31');
    await expect(create(again, '2027-04-15')).rejects.toMatchObject({ code: IMMUTABLE });
    // Overlapping by one day is the same.
    const overlap = await periodRun('2027-04-16', '2027-03-31', '2027-04-29');
    await expect(create(overlap, '2027-04-16')).rejects.toMatchObject({ code: IMMUTABLE });
    // Skipped, the dates bill nothing – and block nothing; a waiting run would still block.
    await run(
      workspaceA,
      `update recurring_runs set status = 'skipped', error_code = 'RECURRING_PERIOD_ALREADY_BILLED',
         completed_at = now() where id = any($1)`,
      [[again, overlap]],
    );
    await expect(
      create(await periodRun('2027-05-15', '2027-04-01', '2027-04-30'), '2027-05-15'),
    ).resolves.toBeTruthy();
    // Without a period the date counts: inside April it is billed already, in June it is not.
    const inApril = await periodRun('2027-04-20', null, null);
    await expect(create(inApril, '2027-04-20')).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      create(await periodRun('2027-06-15', null, null), '2027-06-15'),
    ).resolves.toBeTruthy();
    // Another template may bill the same days.
    const other = await template(workspaceA, contactA);
    const otherRun = uuidv7();
    await run(
      workspaceA,
      `insert into recurring_runs (id, workspace_id, template_id, period_start,
         service_period_start, service_period_end, status, trigger)
       values ($1, $2, $3, '2027-03-15', '2027-03-01', '2027-03-31', 'due', 'schedule')`,
      [otherRun, workspaceA, other],
    );
    await expect(
      run(workspaceA, CREATE, [otherRun, await recurringDraft(workspaceA, other, '2027-03-15')]),
    ).resolves.toBeTruthy();
  });

  it('starts waiting, without invoice, for a template of its own workspace', async () => {
    const id = await template(workspaceA, contactA);
    await expect(
      insertRun(workspaceA, id, '2027-02-28', { status: 'created' }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    const foreign = await template(workspaceB, contactB);
    await expect(insertRun(workspaceA, foreign, '2027-02-28')).rejects.toThrow();
  });

  it('has what each status needs – also with NULL', async () => {
    const id = await template(workspaceA, contactA);
    const runId = await dueRun(workspaceA, id, '2027-02-28');
    await expect(
      run(
        workspaceA,
        `update recurring_runs set status = 'created', completed_at = now() where id = $1`,
        [runId],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(
        workspaceA,
        `update recurring_runs set status = 'failed', completed_at = now() where id = $1`,
        [runId],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(
        workspaceA,
        `update recurring_runs set status = 'skipped', completed_at = null where id = $1`,
        [runId],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    const draft = await recurringDraft(workspaceA, id, '2027-02-28');
    // an issue comes with its code
    await expect(
      run(
        workspaceA,
        `update recurring_runs set status = 'created', outcome = 'draft', invoice_id = $2,
           issue = 'send_blocked', error_code = null, completed_at = now() where id = $1`,
        [runId, draft],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(
        workspaceA,
        `update recurring_runs set status = 'failed', error_code = 'invalid code', completed_at = now()
         where id = $1`,
        [runId],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    // `queued` only with its mail
    await expect(
      run(
        workspaceA,
        `update recurring_runs set status = 'created', outcome = 'queued', invoice_id = $2,
           completed_at = now() where id = $1`,
        [runId, draft],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('takes the service period complete or not at all', async () => {
    const id = await template(workspaceA, contactA);
    await expect(
      run(
        workspaceA,
        `insert into recurring_runs (id, workspace_id, template_id, period_start, service_period_start,
           trigger) values ($1, $2, $3, '2027-02-28', '2027-02-01', 'schedule')`,
        [uuidv7(), workspaceA, id],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(
        workspaceA,
        `insert into recurring_runs (id, workspace_id, template_id, period_start, service_period_start,
           service_period_end, trigger) values ($1, $2, $3, '2027-02-28', '2027-02-28', '2027-02-01',
           'schedule')`,
        [uuidv7(), workspaceA, id],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('keeps template, date, service period and trigger', async () => {
    const id = await template(workspaceA, contactA);
    const runId = await dueRun(workspaceA, id, '2027-02-28');
    for (const change of [
      `period_start = '2027-03-31'`,
      `service_period_end = '2027-03-31'`,
      `caught_up = true`,
      `trigger = 'manual'`,
      `template_id = '${await template(workspaceA, contactA)}'`,
    ]) {
      await expect(
        run(workspaceA, `update recurring_runs set ${change} where id = $1`, [runId]),
      ).rejects.toMatchObject({ code: IMMUTABLE });
    }
  });

  it('points only to the invoice created for exactly its template and date', async () => {
    const id = await template(workspaceA, contactA);
    const other = await template(workspaceA, contactA);
    const runId = await dueRun(workspaceA, id, '2027-02-28');
    const wrongDate = await recurringDraft(workspaceA, id, '2027-03-31');
    const wrongTemplate = await recurringDraft(workspaceA, other, '2027-02-28');
    const plain = await recurringDraft(workspaceA, null, null);
    for (const invoice of [wrongDate, wrongTemplate, plain]) {
      await expect(run(workspaceA, CREATE, [runId, invoice])).rejects.toMatchObject({
        code: IMMUTABLE,
      });
    }
    const right = await recurringDraft(workspaceA, id, '2027-02-28');
    await expect(run(workspaceA, CREATE, [runId, right])).resolves.toBeTruthy();
  });

  it('once created, only the acknowledgement changes – and only once', async () => {
    const id = await template(workspaceA, contactA);
    const runId = await dueRun(workspaceA, id, '2027-02-28');
    const draft = await recurringDraft(workspaceA, id, '2027-02-28');
    await run(workspaceA, CREATE, [runId, draft]);
    await expect(
      run(workspaceA, `update recurring_runs set outcome = 'finalized' where id = $1`, [runId]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      run(
        workspaceA,
        `update recurring_runs set status = 'skipped', outcome = null, invoice_id = null
         where id = $1`,
        [runId],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      run(workspaceA, `update recurring_runs set acknowledged_at = now() where id = $1`, [runId]),
    ).resolves.toBeTruthy();
    await expect(
      run(
        workspaceA,
        `update recurring_runs set acknowledged_at = now() + interval '1 day'
         where id = $1`,
        [runId],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('a discarded draft only drops the link; the run keeps its date', async () => {
    const id = await template(workspaceA, contactA);
    const runId = await dueRun(workspaceA, id, '2027-02-28');
    const draft = await recurringDraft(workspaceA, id, '2027-02-28');
    await run(workspaceA, CREATE, [runId, draft]);
    await run(workspaceA, 'delete from invoices where id = $1', [draft]);
    const rows = await run(
      workspaceA,
      'select status, invoice_id, period_start::text from recurring_runs where id = $1',
      [runId],
    );
    expect(rows.rows[0]).toEqual({
      status: 'created',
      invoice_id: null,
      period_start: '2027-02-28',
    });
    // … and the date stays billed.
    await expect(insertRun(workspaceA, id, '2027-02-28')).rejects.toMatchObject({
      code: UNIQUE_VIOLATION,
    });
  });

  it('a failed run is tried again, but never waits again', async () => {
    const id = await template(workspaceA, contactA);
    const runId = await dueRun(workspaceA, id, '2027-02-28');
    await run(
      workspaceA,
      `update recurring_runs set status = 'failed', error_code = 'INVOICE_PDF_FAILED',
         completed_at = now() where id = $1`,
      [runId],
    );
    await expect(
      run(
        workspaceA,
        `update recurring_runs set status = 'due', error_code = null, completed_at = null
         where id = $1`,
        [runId],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    const draft = await recurringDraft(workspaceA, id, '2027-02-28');
    await expect(
      run(
        workspaceA,
        `update recurring_runs set status = 'created', outcome = 'draft', error_code = null,
           invoice_id = $2, completed_at = now() where id = $1`,
        [runId, draft],
      ),
    ).resolves.toBeTruthy();
  });

  it('is never deleted and invisible to another workspace', async () => {
    const id = await template(workspaceA, contactA);
    const runId = await dueRun(workspaceA, id, '2027-02-28');
    await expect(
      run(workspaceA, 'delete from recurring_runs where id = $1', [runId]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(run(workspaceA, 'truncate recurring_runs')).rejects.toThrow();
    const rows = await run(workspaceB, 'select id from recurring_runs where id = $1', [runId]);
    expect(rows.rowCount).toBe(0);
  });
});

describe('invoices of a template', () => {
  it('carry template and date together – also with NULL', async () => {
    const id = await template(workspaceA, contactA);
    await expect(recurringDraft(workspaceA, id, null)).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(recurringDraft(workspaceA, null, '2027-02-28')).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
  });

  it('R-ABO-05: a template bills a date with one invoice at most', async () => {
    const id = await template(workspaceA, contactA);
    await recurringDraft(workspaceA, id, '2027-04-30');
    await expect(recurringDraft(workspaceA, id, '2027-04-30')).rejects.toMatchObject({
      code: UNIQUE_VIOLATION,
    });
  });

  it('name a template of their own workspace', async () => {
    const foreign = await template(workspaceB, contactB);
    await expect(recurringDraft(workspaceA, foreign, '2027-02-28')).rejects.toThrow();
  });
});
