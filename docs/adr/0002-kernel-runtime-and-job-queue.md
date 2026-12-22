# ADR 0002 – Kernel runtime, job queue schema and fail-closed routing

- Status: accepted

## Context

The kernel (docs/architecture.md) needs a transaction per request bound to one workspace,
events and jobs in that same transaction, and a job queue (pg-boss) – while the app database
role must not run DDL (docs/security.md §7). The contract (`kernel/contract.ts`) defines
`Ctx`, `access()`, `ModuleManifest` and the services, but not how the kernel reaches its
infrastructure.

## Decision

1. **Job queue schema by the migrator.** `pnpm db:migrate` installs the pg-boss schema
   (`pgboss`) with the migrator role and grants DML to the app role
   (`packages/db/src/jobs-schema.ts`). API and worker start pg-boss with `migrate: false`,
   `reindex: false`, `persistQueueStats: false`, so they never issue DDL. Queues are created
   by the app at start-up (plain DML in pg-boss 12 for non-partitioned queues).
2. **Transactional enqueue.** `ctx.enqueue()` sends through pg-boss's `fromDrizzle(tx)`
   adapter inside the unit's transaction. `singletonKey` is enforced by an advisory
   transaction lock plus a lookup, because pg-boss does not enforce it on standard queues.
3. **Kernel runtime.** `runInWorkspace(runtime, unit, fn)` takes a `KernelRuntime`
   (database, job sender, storage, keyring, logger, time source) instead of a bare database.
   Services reach it through `runtimeOf(ctx)`; `access()` reaches the HTTP kernel through the
   Hono context. Both are module-private `WeakMap`s, so `Ctx` stays exactly as contracted.
4. **Fail closed.** A unit of work rolls back on a thrown error _and_ on any response with
   status ≥ 400. Module routers may not use `.use()` or a custom `onError`, and `access()`
   must be the first handler of every route – otherwise the app refuses to start.
5. **Uploads default to binary types.** Without `allowedMimeTypes`, `files.store` accepts
   PDF, PNG and JPEG only; XML and CSV need an explicit opt-in by the caller (stricter than
   the contract comment "default: all", docs/security.md §6).

## Consequences

- A fresh database needs `pnpm db:migrate` before API or worker start (also in tests:
  `startTestDatabase` runs the same migration).
- `ctx.can()` returns `false` for API tokens until token scopes are checked (fail closed).
- System jobs get no database handle (`SystemCtx`); kernel maintenance that touches tenant
  tables (idempotency key cleanup) runs as a workspace cron job instead.
