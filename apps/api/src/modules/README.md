# Backend modules

One folder per business module. Every module has the same anatomy
(docs/architecture.md §4):

```
<module>/
├── module.ts    manifest: name, routes, event handlers, jobs, permissions
├── routes.ts    Hono routes – validation and service call only
├── service.ts   application logic, transactions, emits events
├── repo.ts      the only place with database access of the module
├── events.ts    events emitted / consumed
├── public.ts    the ONLY file other modules may import
└── *.test.ts
```

`pnpm lint` enforces the boundaries (packages/config/eslint/boundaries.js).

## Registering a module

Add the manifest to `index.ts` – one line. API routes (`/api/v1/<name>`), event handlers,
jobs and the typed client (`AppType`) all follow from that list. Module routes are a
`new Hono<AppEnv>()` whose every route starts with `access(…)`; module-wide `.use()` and a
custom `onError` are refused at start-up. Usage example: `kernel/index.ts` and
`kernel/testing/probe-module.ts`.
