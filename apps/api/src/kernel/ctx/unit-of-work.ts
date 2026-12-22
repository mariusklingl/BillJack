// Units of work: every request, event handler run and job run gets one transaction bound to one
// workspace (`app.workspace_id`, row-level security). Events and jobs are written into the same
// transaction, so a rollback takes them back too.
import {
  idSchema,
  roleAllows,
  TOKEN_SCOPE_PERMISSIONS,
  type Permission,
  type WorkspaceRole,
} from '@billjack/contracts';
import type { Tx } from '@billjack/db';
import { sql } from 'drizzle-orm';
import type { Actor, Clock, Ctx } from '../contract.ts';
import { writeOutboxEvent } from '../events/outbox.ts';
import { jobEnvelopeSchema, type JobEnvelope } from '../jobs/envelope.ts';
import type { KernelRuntime } from '../runtime.ts';

export interface WorkspaceUnit {
  readonly workspaceId: string;
  readonly actor: Actor;
  readonly role: WorkspaceRole;
  readonly requestId: string;
  readonly clock: Clock;
}

/** Inside the kernel: the transaction of a unit that may cross workspaces (dispatcher only). */
export interface SystemUnit {
  readonly db: Tx;
  readonly requestId: string;
  readonly clock: Pick<Clock, 'now'>;
}

const runtimes = new WeakMap<Ctx, KernelRuntime>();

/**
 * The role must allow the permission; an API token additionally needs a scope that stands for it
 * (`read` for `read`; `draft`, `finalize`, `send` or `bank` for `write`). `export_year` and
 * `manage` are never reachable with a token.
 */
function actorMay(unit: WorkspaceUnit, permission: Permission): boolean {
  if (!roleAllows(unit.role, permission)) return false;
  if (unit.actor.kind !== 'api_token') return true;
  return unit.actor.scopes.some((scope) => TOKEN_SCOPE_PERMISSIONS[scope] === permission);
}

/** The runtime a `Ctx` was created by – how kernel services reach storage and keys. */
export function runtimeOf(ctx: Ctx): KernelRuntime {
  const runtime = runtimes.get(ctx);
  if (!runtime) throw new Error('This Ctx was not created by the kernel');
  return runtime;
}

/**
 * A read-only view of a job's unit as one member sees it: their role (`can`), their user as the
 * actor (so a source that shows "my" entries finds the person), the same transaction and
 * workspace. For a job that builds something for a person – the weekly brief – and must not show
 * more than the person may see. `emit` and `enqueue` refuse: nothing is recorded in the name of
 * somebody who did not act. Only a job may do this; a request keeps the role of its session.
 */
export function readingAs(
  ctx: Ctx,
  member: { readonly userId: string; readonly role: WorkspaceRole },
): Ctx {
  if (ctx.actor.kind !== 'job') throw new Error('Only a job can read as a member');
  const runtime = runtimeOf(ctx);
  const view: Ctx = Object.freeze({
    ...ctx,
    actor: { kind: 'user' as const, userId: member.userId, sessionId: ctx.requestId },
    role: member.role,
    can: (permission: Permission) => roleAllows(member.role, permission),
    emit: () => Promise.reject(new Error('A read-only view records nothing')),
    enqueue: () => Promise.reject(new Error('A read-only view queues nothing')),
  });
  runtimes.set(view, runtime);
  return view;
}

/**
 * Guards the transaction handle: after the unit has ended, the pooled connection may already
 * serve another unit, so any further use is an error instead of a silent cross-talk.
 */
function guardedTx(tx: Tx, isOpen: () => boolean): Tx {
  return new Proxy(tx, {
    get(target, property) {
      if (!isOpen()) throw new Error('This unit of work has ended; its Ctx can no longer be used');
      const value: unknown = Reflect.get(target, property, target);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]): unknown => Reflect.apply(value, target, args);
    },
  });
}

/**
 * Runs `fn` in a transaction bound to the workspace. Commits when `fn` resolves; any thrown
 * error rolls back everything, including emitted events and enqueued jobs.
 */
export async function runInWorkspace<T>(
  runtime: KernelRuntime,
  unit: WorkspaceUnit,
  fn: (ctx: Ctx) => Promise<T>,
): Promise<T> {
  const workspaceId = idSchema.parse(unit.workspaceId);
  return runtime.db.transaction(async (rawTx) => {
    await rawTx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`);
    let open = true;
    const tx = guardedTx(rawTx, () => open);
    const ctx: Ctx = {
      requestId: unit.requestId,
      workspaceId,
      actor: unit.actor,
      role: unit.role,
      db: tx,
      clock: unit.clock,
      can: (permission) => actorMay(unit, permission),
      emit: async (definition, payload, audit) => {
        await writeOutboxEvent(tx, { ...unit, workspaceId }, definition, payload, audit);
      },
      enqueue: async (job, data, options = {}) => {
        const parsed: unknown = job.schema.parse(data);
        const envelope: JobEnvelope = jobEnvelopeSchema.parse({
          kind: 'run',
          ...(job.scope === 'system' ? {} : { workspaceId }),
          requestId: unit.requestId,
          data: parsed,
        });
        await runtime.jobs.send(tx, job.name, envelope, options);
      },
    };
    Object.freeze(ctx);
    runtimes.set(ctx, runtime);
    try {
      return await fn(ctx);
    } finally {
      open = false;
    }
  });
}

/**
 * Runs `fn` in the system scope (`app.scope = 'system'`): only kernel tables with the
 * `tenant_or_system` policy become readable across workspaces. Kernel-internal – for the event
 * dispatcher and system jobs; never handed to a module.
 */
export async function runAsSystem<T>(
  runtime: KernelRuntime,
  requestId: string,
  fn: (unit: SystemUnit) => Promise<T>,
): Promise<T> {
  return runtime.db.transaction(async (rawTx) => {
    await rawTx.execute(sql`select set_config('app.scope', 'system', true)`);
    let open = true;
    const db = guardedTx(rawTx, () => open);
    try {
      return await fn({ db, requestId, clock: { now: runtime.now } });
    } finally {
      open = false;
    }
  });
}
