// The worklist register (PLT-05) against a real PostgreSQL: sources announced in a manifest are
// collected, filtered by permission, sorted, and a source that fails does not take the others
// down. Probe sources stand in for the modules (the real ones are checked in
// `apps/api/src/work-items.integration.test.ts`).
import { workItemsResponseSchema, type WorkItem } from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defineWorkItems } from '../../kernel/index.ts';
import { readJson, startDashboardBed, type DashboardBed } from './testing.ts';

let t: DashboardBed;
const SECRET_IN_ERROR = 'DE89370400440532013000 hat Geheimnis-4711';

const item = (key: string, extra: Partial<WorkItem> = {}): WorkItem => ({
  key,
  kind: 'probe_entry',
  severity: 'info',
  title: `Eintrag ${key}`,
  href: '/invoices',
  ...extra,
});

const sources = [
  defineWorkItems({
    key: 'probe.mixed',
    label: 'Probe gemischt',
    load: () =>
      Promise.resolve([
        item('probe.mixed:info-late', { dueDate: '2027-04-01' }),
        item('probe.mixed:warning', { severity: 'warning', dueDate: '2027-03-20' }),
        item('probe.mixed:urgent-later', { severity: 'urgent', dueDate: '2027-03-10' }),
        item('probe.mixed:urgent-early', { severity: 'urgent', dueDate: '2027-03-01' }),
        item('probe.mixed:info-undated'),
        item('probe.mixed:warning-same-day-b', { severity: 'warning', dueDate: '2027-03-21' }),
        item('probe.mixed:warning-same-day-a', { severity: 'warning', dueDate: '2027-03-21' }),
      ]),
  }),
  defineWorkItems({
    key: 'probe.write',
    label: 'Probe nur Schreiben',
    permission: 'write',
    load: () => Promise.resolve([item('probe.write:only-writers')]),
  }),
  defineWorkItems({
    key: 'probe.workspace',
    label: 'Probe Arbeitsbereich',
    // Reads with the workspace of the context, as every real source does.
    load: async (ctx) => {
      const [row] = await ctx.db
        .execute<{ workspace: string }>(
          sql`select current_setting('app.workspace_id', true) as workspace`,
        )
        .then((result) => result.rows);
      return [
        item(
          `probe.workspace:${row?.workspace === ctx.workspaceId ? 'bound' : 'unbound'}:${ctx.workspaceId}`,
        ),
      ];
    },
  }),
  defineWorkItems({
    key: 'probe.throws',
    label: 'Probe wirft',
    load: () => Promise.reject(new Error(SECRET_IN_ERROR)),
  }),
  defineWorkItems({
    key: 'probe.sql',
    label: 'Probe fehlerhafte Abfrage',
    // A failed statement aborts the transaction; the savepoint must keep the next source alive.
    load: async (ctx) => {
      await ctx.db.execute(sql`select * from table_that_does_not_exist`);
      return [item('probe.sql:never')];
    },
  }),
  defineWorkItems({
    key: 'probe.after',
    label: 'Probe danach',
    load: async (ctx) => {
      await ctx.db.execute(sql`select 1`);
      return [item('probe.after:still-here')];
    },
  }),
  defineWorkItems({
    key: 'probe.malformed',
    label: 'Probe ungültig',
    load: () => Promise.resolve([item('probe.malformed:x', { href: 'https://evil.example/' })]),
  }),
  defineWorkItems({
    key: 'probe.twice',
    label: 'Probe doppelt',
    load: () =>
      Promise.resolve([item('probe.mixed:warning', { title: 'Zweiter mit gleichem Schlüssel' })]),
  }),
];

beforeAll(async () => {
  t = await startDashboardBed(sources);
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const itemsFor = async (session: string): Promise<WorkItem[]> =>
  workItemsResponseSchema.parse(await readJson(await t.call('/work-items', { session }))).items;

describe('GET /dashboard/work-items', () => {
  it('needs a session', async () => {
    expect((await t.call('/work-items')).status).toBe(401);
  });

  it('PLT-05: sorts most urgent first, then by due date, then by key', async () => {
    const keys = (await itemsFor(t.sessions.owner))
      .map((entry) => entry.key)
      .filter((key) => key.startsWith('probe.mixed'));
    expect(keys).toEqual([
      'probe.mixed:urgent-early',
      'probe.mixed:urgent-later',
      'probe.mixed:warning',
      'probe.mixed:warning-same-day-a',
      'probe.mixed:warning-same-day-b',
      'probe.mixed:info-late',
      'probe.mixed:info-undated',
    ]);
  });

  it('PLT-05: shows a source only to roles with its permission', async () => {
    const owner = (await itemsFor(t.sessions.owner)).map((entry) => entry.key);
    const member = (await itemsFor(t.sessions.member)).map((entry) => entry.key);
    const readonly = (await itemsFor(t.sessions.readonly)).map((entry) => entry.key);
    expect(owner).toContain('probe.write:only-writers');
    expect(member).toContain('probe.write:only-writers');
    expect(readonly).not.toContain('probe.write:only-writers');
    expect(readonly).toContain('probe.mixed:urgent-early');
  });

  it('PLT-05: a source that throws becomes one entry and the others stay', async () => {
    const entries = await itemsFor(t.sessions.owner);
    const failed = entries.filter((entry) => entry.kind === 'source_failed');
    expect(failed.map((entry) => entry.key).sort()).toEqual([
      'dashboard.source_failed:probe.malformed',
      'dashboard.source_failed:probe.sql',
      'dashboard.source_failed:probe.throws',
    ]);
    expect(failed.find((entry) => entry.key.endsWith('probe.throws'))).toMatchObject({
      severity: 'warning',
      title: 'Einträge aus „Probe wirft“ konnten nicht geladen werden',
    });
    // The failed statement did not poison the transaction: the next source loaded.
    expect(entries.map((entry) => entry.key)).toContain('probe.after:still-here');
    expect(entries.map((entry) => entry.key)).not.toContain('probe.sql:never');
  });

  it('PLT-05: a malformed entry (a link out of the app) fails its source, not the page', async () => {
    const entries = await itemsFor(t.sessions.owner);
    expect(entries.map((entry) => entry.key)).not.toContain('probe.malformed:x');
    expect(entries.every((entry) => entry.href.startsWith('/'))).toBe(true);
  });

  it('logs the failed source by key and error name, never its data', async () => {
    const before = t.bed.logLines.length;
    await itemsFor(t.sessions.owner);
    const lines = t.bed.logLines.slice(before).filter((line) => line.includes('work item source'));
    expect(lines.length).toBeGreaterThanOrEqual(3);
    expect(lines.some((line) => line.includes('probe.throws'))).toBe(true);
    for (const line of lines) {
      expect(line).not.toContain('Geheimnis-4711');
      expect(line).not.toContain('DE89370400440532013000');
    }
  });

  it('PLT-05: the first entry wins when two sources use the same key', async () => {
    const entries = (await itemsFor(t.sessions.owner)).filter(
      (entry) => entry.key === 'probe.mixed:warning',
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]?.title).toBe('Eintrag probe.mixed:warning');
  });

  it('keeps the workspaces apart: a source reads with the workspace of the request', async () => {
    const own = (await itemsFor(t.sessions.owner)).find((entry) =>
      entry.key.startsWith('probe.workspace'),
    );
    const other = (await itemsFor(t.sessions.ownerB)).find((entry) =>
      entry.key.startsWith('probe.workspace'),
    );
    expect(own?.key).toBe(`probe.workspace:bound:${t.bed.workspaces.a.id}`);
    expect(other?.key).toBe(`probe.workspace:bound:${t.bed.workspaces.b.id}`);
  });
});
