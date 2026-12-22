// Acceptance: tenant isolation. Code running in workspace A sees and changes nothing of B –
// enforced by row-level security even when a query has no workspace filter at all.
import { schema } from '@billjack/db';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { numbering } from '../numbering/numbering.ts';
import { startTestbed, type Testbed } from '../testing/testbed.ts';
import { runAsSystem, runInWorkspace } from './unit-of-work.ts';

let bed: Testbed;

beforeAll(async () => {
  bed = await startTestbed();
  for (const workspace of [bed.workspaces.a, bed.workspaces.b]) {
    await bed.inWorkspace(workspace, (ctx) =>
      numbering.change(ctx, 'contact', { format: 'K-%NUMBER', nextValue: 1010 }),
    );
  }
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

describe('tenant isolation (RLS)', () => {
  it('a route in workspace A reads only A, even without WHERE', async () => {
    const session = bed.signIn(bed.users.owner);
    const response = await bed.request('/api/v1/probe/sequences', { session });
    expect(await response.json()).toEqual({ workspaces: [bed.workspaces.a.id] });
  });

  it('a route in workspace A changes only A, even without WHERE', async () => {
    const session = bed.signIn(bed.users.owner);
    const response = await bed.request('/api/v1/probe/sequences/bump', { method: 'POST', session });
    expect(await response.json()).toEqual({ workspaces: [bed.workspaces.a.id] });
    const b = await bed.inWorkspace(bed.workspaces.b, (ctx) => numbering.get(ctx, 'contact'));
    expect(b?.nextValue).toBe(1010);
  });

  it('a service in workspace A cannot write rows for B', async () => {
    await expect(
      bed.inWorkspace(bed.workspaces.a, (ctx) =>
        ctx.db.insert(schema.numberSequences).values({
          workspaceId: bed.workspaces.b.id,
          type: 'product',
          format: 'P-%NUMBER',
          nextValue: 1,
        }),
      ),
    ).rejects.toThrow();
  });

  it('every tenant table is empty for B after writes in A', async () => {
    await bed.inWorkspace(bed.workspaces.a, async (ctx) => {
      await ctx.emit(
        (await import('../testing/probe-module.ts')).ProbeCreated,
        { itemId: bed.workspaces.a.id, name: 'nur A' },
        { entity: { type: 'probe_item', id: bed.workspaces.a.id }, summary: 'nur A' },
      );
    });
    await bed.settle();
    const seenFromB = await bed.inWorkspace(bed.workspaces.b, async (ctx) => {
      const outbox = await ctx.db.select().from(schema.outboxEvents);
      const audit = await ctx.db.select().from(schema.auditLog);
      const deliveries = await ctx.db.select().from(schema.eventDeliveries);
      return [...outbox, ...audit, ...deliveries].filter(
        (row) => row.workspaceId !== bed.workspaces.b.id,
      );
    });
    expect(seenFromB).toEqual([]);
  });

  it('a unit without workspace setting sees nothing, the system scope only the outbox', async () => {
    const rows = await bed.runtime.db.select().from(schema.numberSequences);
    expect(rows).toEqual([]);
    const system = await runAsSystem(bed.runtime, 'test', async (s) => ({
      outbox: (await s.db.select().from(schema.outboxEvents)).length,
      sequences: (await s.db.select().from(schema.numberSequences)).length,
    }));
    expect(system.outbox).toBeGreaterThan(0);
    expect(system.sequences).toBe(0);
  });

  it('the workspace setting does not leak to the next unit on the same connection', async () => {
    for (let i = 0; i < 5; i += 1) {
      await bed.inWorkspace(bed.workspaces.a, (ctx) => numbering.get(ctx, 'contact'));
      const setting = await bed.runtime.db.execute<{ value: string | null }>(
        sql`select nullif(current_setting('app.workspace_id', true), '') as value`,
      );
      expect(setting.rows[0]?.value ?? null).toBeNull();
    }
  });

  it('refuses a workspace ID that is not a UUID', async () => {
    await expect(
      runInWorkspace(
        bed.runtime,
        {
          workspaceId: "x' or true --",
          actor: { kind: 'job', name: 'test.direct' },
          role: 'owner',
          requestId: 'test',
          clock: { now: () => new Date(), today: () => '2027-03-05' },
        },
        () => Promise.resolve(),
      ),
    ).rejects.toThrow();
  });
});
