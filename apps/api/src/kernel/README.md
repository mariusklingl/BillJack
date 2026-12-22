# Kernel

Cross-cutting services every module builds on. The kernel never imports a module; modules are
listed in `src/modules/index.ts` and wired up by `app.ts` (routes) and `worker.ts` (handlers,
jobs). Modules import **only** from `kernel/index.ts`.

| Folder       | Content                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------- |
| `ctx/`       | unit of work: `runInWorkspace` (transaction + `app.workspace_id` for RLS), `runAsSystem`                            |
| `http/`      | pipeline (request ID, headers, body limit, origin check, rate limit, errors), `access()`, idempotency, `validate()` |
| `registry/`  | `defineModule`, `mountModules` (refuses routes without `access()`), `listRoutes`                                    |
| `events/`    | outbox writer, dispatcher (worker), handler delivery with `event_deliveries`                                        |
| `audit/`     | handler `kernel.audit`, hash chain, `verifyChain`, `listAuditEntries`                                               |
| `jobs/`      | pg-boss behind `JobQueue`, transactional `enqueue`, cron in Europe/Berlin, failed jobs                              |
| `files/`     | filesystem storage, `files.store`/`files.read`, safe delivery headers                                               |
| `numbering/` | `numbering.next` (row lock, R-NUM-01…04), `numbering.change`                                                        |
| `crypto/`    | `SecretKeyring` (AES-256-GCM envelope), `secrets` service                                                           |
| `testing/`   | test-only: testbed (real PostgreSQL + pg-boss), probe module, test session resolver                                 |

Rules: every route declares `access()` as its first handler; the workspace comes only from the
session; database access of a request runs in its unit of work (`c.get('ctx').db`).
