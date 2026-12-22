// A module that exists only for the kernel's own tests (never in the registry of the app):
// routes of every access kind, one event, handlers and a job – so the acceptance tests of the
// kernel run without any business module.
import { defineEvent, idSchema } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv, EventHandler, WorkspaceJob } from '../contract.ts';
import { access } from '../http/access.ts';
import { validate } from '../http/validate.ts';
import { defineModule } from '../registry/registry.ts';

export const ProbeCreated = defineEvent(
  'probe.created',
  1,
  z.object({ itemId: idSchema, name: z.string() }),
);

export interface ProbeState {
  /** Event IDs seen by `probe.record`, once per successful run. */
  readonly recorded: string[];
  /** Attempts of `probe.flaky`, successful or not. */
  flakyAttempts: number;
  /** How many of the next `probe.flaky` attempts fail. */
  flakyFailures: number;
  /** Items seen by the job `probe.remember`. */
  readonly remembered: { workspaceId: string; itemId: string }[];
  /** `/probe/items/slow` waits for this before it answers. */
  gate: Promise<void>;
}

const sqlIncrement = sql`${schema.numberSequences.nextValue} + 1`;

const itemInput = z.object({ name: z.string().trim().min(1).max(50) });

export function createProbeModule() {
  const state: ProbeState = {
    recorded: [],
    flakyAttempts: 0,
    flakyFailures: 0,
    remembered: [],
    gate: Promise.resolve(),
  };

  const rememberJob: WorkspaceJob<{ itemId: string }> = {
    name: 'probe.remember',
    scope: 'workspace',
    schema: z.object({ itemId: idSchema }),
    handle: (ctx, data) => {
      state.remembered.push({ workspaceId: ctx.workspaceId, itemId: data.itemId });
      return Promise.resolve();
    },
  };

  const recordHandler: EventHandler<typeof ProbeCreated> = {
    name: 'probe.record',
    event: ProbeCreated,
    handle: (_ctx, event) => {
      state.recorded.push(event.id);
      return Promise.resolve();
    },
  };

  const flakyHandler: EventHandler<typeof ProbeCreated> = {
    name: 'probe.flaky',
    event: ProbeCreated,
    handle: () => {
      state.flakyAttempts += 1;
      if (state.flakyFailures > 0) {
        state.flakyFailures -= 1;
        return Promise.reject(new Error('probe handler failed on purpose'));
      }
      return Promise.resolve();
    },
  };

  const createItem = async (ctx: AppEnv['Variables']['ctx'], name: string) => {
    const itemId = uuidv7();
    await ctx.emit(
      ProbeCreated,
      { itemId, name },
      {
        entity: { type: 'probe_item', id: itemId },
        summary: `Probe ${name} angelegt`,
      },
    );
    await ctx.enqueue(rememberJob, { itemId });
    return itemId;
  };

  const routes = new Hono<AppEnv>()
    .get('/public', access({ kind: 'public' }), (c) => c.json({ ok: true }))
    .get('/me', access({ kind: 'session' }), (c) => c.json({ userId: c.get('session').userId }))
    .get('/admin', access({ kind: 'instance' }), (c) => c.json({ ok: true }))
    .post('/admin/danger', access({ kind: 'instance', reauth: true }), (c) => c.json({ ok: true }))
    // Reads and writes WITHOUT a workspace filter: row-level security must contain them.
    .get('/sequences', access({ kind: 'workspace', permission: 'read' }), async (c) => {
      const rows = await c.get('ctx').db.select().from(schema.numberSequences);
      return c.json({ workspaces: rows.map((row) => row.workspaceId) });
    })
    .post('/sequences/bump', access({ kind: 'workspace', permission: 'write' }), async (c) => {
      const table = schema.numberSequences;
      const rows = await c
        .get('ctx')
        .db.update(table)
        .set({ nextValue: sqlIncrement })
        .returning({ workspaceId: table.workspaceId });
      return c.json({ workspaces: rows.map((row) => row.workspaceId) });
    })
    .post(
      '/items',
      access({ kind: 'workspace', permission: 'write' }),
      validate('json', itemInput),
      async (c) => {
        const itemId = await createItem(c.get('ctx'), c.req.valid('json').name);
        return c.json({ itemId }, 201);
      },
    )
    .post('/items/slow', access({ kind: 'workspace', permission: 'write' }), async (c) => {
      await state.gate;
      const itemId = await createItem(c.get('ctx'), 'langsam');
      return c.json({ itemId }, 201);
    })
    .post('/items/:id/rename', access({ kind: 'workspace', permission: 'write' }), (c) =>
      c.json({ id: c.req.param('id') }),
    )
    .post('/items/rejected', access({ kind: 'workspace', permission: 'write' }), async (c) => {
      await createItem(c.get('ctx'), 'abgelehnt');
      return c.json({ error: 'rejected' }, 422);
    })
    .get('/export', access({ kind: 'workspace', permission: 'export_year' }), (c) =>
      c.json({ ok: true }),
    )
    .post('/settings', access({ kind: 'workspace', permission: 'manage' }), (c) =>
      c.json({ ok: true }),
    )
    .post('/secure', access({ kind: 'workspace', permission: 'manage', reauth: true }), (c) =>
      c.json({ ok: true }),
    )
    .post('/fail', access({ kind: 'workspace', permission: 'write' }), async (c) => {
      await createItem(c.get('ctx'), 'kaputt');
      throw new Error(
        'probe failure with secret DE00123456789012345678 and jana@nordlicht.example',
      );
    });

  const module = defineModule({
    name: 'probe',
    routes,
    handlers: [recordHandler, flakyHandler],
    jobs: [rememberJob],
  });

  return { module, state, rememberJob };
}
