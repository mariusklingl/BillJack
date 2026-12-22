# Architecture

BillJack is a self-hosted bookkeeping application for freelancers under the German small-business
rule (Kleinunternehmerregelung). The goal of the architecture: a system that does bookkeeping
reliably for one person today and can grow tomorrow – more users, AI steps, a CRM – **without
rebuilding the core**.

Section numbers are stable: source code refers to them (for example "docs/architecture.md §6").
Related documents: [data-model.md](data-model.md), [security.md](security.md),
[business-rules.md](business-rules.md), [features.md](features.md), [conventions.md](conventions.md),
[api.md](api.md), [mcp.md](mcp.md), [operations.md](operations.md) and the decisions in
[`adr/`](adr/).

---

## Overview in two minutes

BillJack is a **modular monolith**: one deployment, one database, but strictly separated business
modules. Three processes run from one codebase: the **web app** (static files), the **API**
(Hono on Node.js) and the **worker** (events, jobs, cron). PostgreSQL is the only stateful
service besides a file volume; there is no Redis and no message broker.

```mermaid
flowchart LR
  Browser["Browser<br/>React single-page app"] --> Caddy["Caddy<br/>TLS, static app"]
  Assistant["AI assistant / script"] -- "API token" --> Caddy
  Caddy --> API

  subgraph API["API process (Hono)"]
    direction TB
    Pipeline["HTTP pipeline<br/>request ID · headers · origin check · rate limit"]
    Access["access() + validate()<br/>session or token · workspace · permission"]
    Modules["Modules<br/>invoices · receipts · banking · allocation · …"]
    MCP["MCP server<br/>/api/v1/mcp"]
    Pipeline --> Access --> Modules
    MCP -- "same routes, caller's token" --> Pipeline
  end

  subgraph Worker["Worker process"]
    direction TB
    Dispatcher["Event dispatcher"]
    Handlers["Event handlers<br/>audit · search · allocation · webhooks · …"]
    Jobs["Jobs and cron<br/>mail · PDF · recurring invoices · inbox fetch · nightly checks"]
    Dispatcher --> Handlers
  end

  Modules -- "one transaction:<br/>data + outbox event + job" --> DB[("PostgreSQL<br/>row-level security<br/>immutability triggers<br/>outbox · pg-boss queue")]
  DB --> Dispatcher
  DB --> Jobs
  Modules --> Files[("File volume<br/>receipts, PDFs")]
  Jobs --> Mail["Mail servers<br/>SMTP · IMAP (read-only)"]
  Handlers -. "only if enabled" .-> AIProv["AI provider"]
  Handlers -. "signed POST" .-> Hooks["Webhook targets"]
```

How a request travels:

1. The request passes the **pipeline** (request ID, security headers, body limit, `Origin` check,
   rate limit, uniform error answers).
2. The route's `access(…)` resolves the session (or API token), the **workspace** stored in it,
   the role and the needed permission; `validate(…)` checks input with the Zod schema from
   `packages/contracts`. A route without `access(…)` does not start.
3. The route calls a **service** with a `Ctx`. The kernel opens **one transaction** that is bound
   to the workspace (`app.workspace_id`, which row-level security checks).
4. The service reads and writes through its **repository** (the only place with queries),
   enforces the business rules from `packages/domain` and **writes events and jobs into the same
   transaction** (outbox). A rollback takes them back too.
5. After the commit, the **worker** delivers each event at least once to every registered
   handler (audit log, search index, allocation suggestions, webhooks, …) and runs jobs
   (mail, PDF, recurring invoices, inbox fetch, nightly consistency checks).

---

## 1. Guiding principles

1. **Modular monolith.** One deployment, one database – but strictly separated business modules
   with their own public interface. No module reaches into the tables of another.
2. **Events instead of cross-references.** Modules inform each other through domain events
   ("invoice finalized"). New features hook into events instead of changing existing code.
3. **Contract first.** Every interface (API schema, event payload, tables) is defined as a Zod or
   Drizzle schema before it is implemented.
4. **Immutability where the law demands it.** Finalized documents, imported bank lines and the
   audit log are append-only – enforced by the database, not only by code.
5. **AI is a suggestion, not a bookkeeper.** AI results are stored as suggestions with origin and
   confidence; booking is done by a person or by an explicitly created rule.
6. **Multi-tenant from day one.** Every business table carries `workspace_id`. One instance can
   host several workspaces (and several people per workspace).
7. **Security is architecture.** See [security.md](security.md); its rules are binding for every
   module.

---

## 2. Technology

| Layer           | Choice                                                                  | Why                                                            |
| --------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------- |
| Language        | TypeScript (strict) everywhere                                          | one type system from database to UI                            |
| Runtime         | Node.js 24, the API runs TypeScript directly (type stripping, ADR 0001) | no build step for the server                                   |
| Monorepo        | pnpm workspaces + Turborepo                                             | clear package boundaries, fast builds                          |
| API             | Hono on Node.js                                                         | small; `hono/client` gives typed calls to the web app          |
| Validation      | Zod                                                                     | one schema for request, response and form                      |
| Database        | PostgreSQL 17                                                           | row-level security, triggers, transactions                     |
| DB access       | Drizzle ORM + drizzle-kit                                               | close to SQL; migrations as reviewable SQL files               |
| Background jobs | pg-boss                                                                 | queue and cron in PostgreSQL, no Redis (ADR 0002)              |
| Auth            | better-auth (Hono + Drizzle)                                            | password (Argon2id), TOTP, sessions – not home-made (ADR 0003) |
| Frontend        | React 19 + Vite                                                         |                                                                |
| Routing / data  | TanStack Router + TanStack Query                                        | typed routes, cache, optimistic updates                        |
| Forms           | React Hook Form + Zod resolver                                          | the same schemas as the API                                    |
| UI base         | Tailwind CSS v4 + Radix primitives, variants with `cva`                 | one own, clean UI library on accessible parts (ADR 0004)       |
| Tables          | TanStack Table                                                          | large lists, column configuration                              |
| PDF             | `@react-pdf/renderer` behind a renderer interface (`packages/pdf`)      | exchangeable                                                   |
| E-mail          | Nodemailer (SMTP) + ImapFlow (IMAP)                                     | sending, "sent" folder, read-only inbox fetch                  |
| Files           | `StorageAdapter`; the file-system volume driver is built, S3 is planned | receipts do not live in the database                           |
| Tests           | Vitest, Testcontainers (real PostgreSQL), Playwright                    | business logic against a real database, E2E for core flows     |
| Deployment      | Docker Compose, Caddy (TLS); encrypted backups with restic              | simple and reproducible ([operations.md](operations.md))       |

---

## 3. Repository structure

```
billjack/
├── apps/
│   ├── api/                 Hono server: HTTP process and worker process
│   │   └── src/
│   │       ├── kernel/      auth, workspace context, events, audit, jobs, files, numbering,
│   │       │                mail, AI port, crypto, HTTP pipeline, registry
│   │       ├── modules/     one folder per business module (section 4, 5)
│   │       ├── mcp/         the MCP server (a module of the registry, section 7)
│   │       ├── app.ts       composes the HTTP app from the registry
│   │       ├── main.ts      HTTP entry point
│   │       └── worker.ts    worker entry point: dispatcher, handlers, jobs, cron
│   └── web/                 React app
│       └── src/
│           ├── app/         shell, router, session, module list
│           ├── api/         typed API client, one error type
│           ├── forms/       form helpers
│           ├── ui/          the UI library: primitives → patterns → layouts
│           ├── i18n/        texts (German)
│           └── modules/     one folder per business module, mirrors the API modules
├── packages/
│   ├── contracts/           Zod schemas: API DTOs, event payloads, enums  ← "contract first"
│   ├── db/                  Drizzle schema (one file per module), migrations, fixtures, seeds
│   ├── domain/              pure business logic without I/O: money, numbering, due dates,
│   │                        EÜR calculation, matching, e-invoice reader/writer, …
│   ├── pdf/                 document templates and the renderer interface
│   └── config/              shared tsconfig, ESLint (module boundaries, UI rules), Prettier
├── euer-schema/             EÜR line schema per tax year (JSON), mirrored in packages/domain
├── infra/                   Docker Compose files, Caddy, backup scripts, PostgreSQL init
├── e2e/                     Playwright tests
├── website/                 project website and user documentation (VitePress)
└── docs/                    this documentation, ADRs, operations handbook
```

`packages/domain` is deliberately free of database and HTTP. It holds the logic that **must** be
right (money, VAT status, EÜR, matching) and that can therefore be secured by fast, pure unit
tests.

---

## 4. Anatomy of a module

Every module lives under `apps/api/src/modules/<name>/` with the same layout (a module may have
more files, but these are always there):

```
<name>/
├── module.ts     manifest: name, routes, event handlers, jobs, permissions, worklist and
│                 export sources, sealed secrets
├── routes.ts     Hono routes – validation and a call to the service, nothing else
├── service.ts    application logic, transactions, emits events
├── repo.ts       the only place with database access of the module
├── events.ts     which events the module emits and consumes
├── public.ts     the ONLY file other modules may import
└── *.test.ts
```

**Rules (enforced by ESLint, `packages/config/eslint/boundaries.js`):**

- A module imports another module only through that module's `public.ts`.
- No module reads or writes tables of another module. Foreign data comes through `public.ts` or
  through events.
- Modules import the kernel only through `kernel/index.ts`; the kernel never imports a module.
- Every service function gets a `Ctx` (workspace, actor, transaction, clock). Without a
  `workspace_id` there is no database access.
- `packages/domain` imports only `packages/contracts`; `packages/contracts` imports nothing from
  the repository.
- On the web side the same applies: web modules import each other only through `public.ts` and
  reach the UI library only through `apps/web/src/ui/index.ts`.

**Registering a module** takes one line in `apps/api/src/modules/index.ts`. Routes
(`/api/v1/<name>`), event handlers, jobs, the worklist, the export and the typed client follow
from that list. `app.ts` knows no module internals.

The web side mirrors this: `apps/web/src/modules/<name>/` exports routes, navigation entries,
command-palette actions and dashboard widgets through a manifest (`defineModule`), registered in
`apps/web/src/app/module-list.ts`.

---

## 5. Module map

```
 Master data         Outgoing                Incoming / money            Evaluation
┌────────────┐   ┌────────────────┐   ┌────────────────────┐   ┌──────────────────┐
│ contacts   │◄──│ invoices       │   │ receipts           │   │ reports (EÜR)    │
│ catalog    │   │ credit-notes   │   │ banking            │──►│ assets           │
│ categories │   │ offers         │   │ allocation         │   │ tax-reserve      │
│ settings   │   │ recurring      │──►│ inbox (mail → draft)│  │ dashboard        │
│            │   │ dunning        │   │                    │   │ digest · search  │
│            │   │ delivery       │   │                    │   │ export · migration│
└────────────┘   └────────────────┘   └────────────────────┘   └──────────────────┘
                          ▲  events  ▲
        ┌─────────────────┴──────────┴────────────────────┐
        │ kernel: auth · workspaces · events · audit · jobs │
        │ files · numbering · mail · crypto · AI port       │
        └──────────────────────────────────────────────────┘
        ai · api-access (tokens, webhooks) · mcp  – plug in through events and public.ts
```

The list below is the content of `apps/api/src/modules/` and `apps/web/src/modules/`. A module
exists on the web side unless noted.

| Module (folder)            | Responsibility                                                                                                                             | Examples of events                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| `settings`                 | company profile, bank details, letterhead, text templates, units, tax status over time, number ranges, change log                          | `settings.company_updated`, `settings.tax_status_changed` |
| `contacts`                 | contacts, contact persons, addresses, channels, bank accounts                                                                              | `contact.created`, `contact.updated`                      |
| `catalog`                  | products and services (URL segment `products`)                                                                                             | `product.created`                                         |
| `categories`               | booking categories ↔ EÜR positions, start categories per workspace                                                                         | `category.created`                                        |
| `invoices`                 | draft, finalize, PDF, status, e-invoice (XRechnung) writing, takeover of old invoices                                                      | `invoice.finalized`, `invoice.paid`, `invoice.cancelled`  |
| `credit-notes`             | routes and screens for cancellations and corrections (URL segment `corrections`); the correction rows and their writing live in `invoices` | `correction.finalized`                                    |
| `offers`                   | quotes with versions, conversion into an invoice                                                                                           | `offer.finalized`, `offer.accepted`, `offer.converted`    |
| `recurring`                | recurring-invoice templates, scheduling, automatic sending                                                                                 | `recurring.run_completed`, `recurring.run_failed`         |
| `dunning`                  | reminder levels and notices                                                                                                                | `dunning.notice_created`                                  |
| `delivery`                 | mail accounts (SMTP/IMAP), the send dialog, sent-mail log                                                                                  | `mail.queued`, `mail.sent`, `mail.failed`                 |
| `receipts`                 | incoming receipts, manual entry, e-invoice reading, foreign currency, reverse charge                                                       | `receipt.finalized`, `receipt.paid`                       |
| `inbox`                    | read-only mailbox fetch that turns mail attachments into receipt drafts                                                                    | `inbox.message_received`                                  |
| `banking`                  | payment accounts, bank import (N26 profile, generic CSV, camt.053), coverage, manual lines                                                 | `bank.imported`, `bank.transaction_recorded`              |
| `allocation`               | bank line ↔ document, suggestions, rules, work list, year locks                                                                            | `allocation.created`, `allocation.reversed`               |
| `reports`                  | EÜR, year-end check, year closing with snapshot and PDF                                                                                    | `report.year_closed`                                      |
| `assets`                   | fixed assets and depreciation                                                                                                              | `asset.created`, `asset.depreciation_booked`              |
| `tax-reserve`              | reserve rate, prepayment notices, due dates                                                                                                | `tax_reserve.notice_recorded`                             |
| `dashboard`                | key figures and the worklist ("to do") collected from the modules                                                                          | –                                                         |
| `digest`                   | the brief a person sends to their own mailbox                                                                                              | `digest.sent`                                             |
| `search`                   | global search index and the activity timeline                                                                                              | `search.index_rebuilt`                                    |
| `export`                   | full export (ZIP of CSV, JSON, files) and export of one tax year                                                                           | `export.finished`                                         |
| `migration`                | data takeover from CSV (contacts, products), old invoices, number-range start values                                                       | `migration.import_finished`                               |
| `ai`                       | AI settings, receipt reading, suggestions, text drafts                                                                                     | `ai.suggestion_created`                                   |
| `api-access`               | API tokens and webhooks (the web UI lives inside `settings`; no folder of its own)                                                         | `api_token.created`, `webhook.created`                    |
| `mcp` (`apps/api/src/mcp`) | the MCP server (no web module)                                                                                                             | –                                                         |

The web side also has `modules/kernel`: shared types (`WebModule`, `defineModule`) every module
manifest uses; it is not a business module.

The kernel (`apps/api/src/kernel/`):

| Folder                                                  | Content                                                                                         |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `ctx/`                                                  | units of work: `runInWorkspace` (transaction + `app.workspace_id`), `runAsSystem`               |
| `http/`                                                 | pipeline, `access()`, `validate()`, idempotency, rate limit, security headers                   |
| `registry/`                                             | `defineModule`, `mountModules` (refuses routes without `access()`), worklist and export sources |
| `events/`                                               | outbox writer, dispatcher, handler delivery with `event_deliveries`                             |
| `audit/`                                                | the handler that writes the hash-chained audit log, `verifyChain`                               |
| `jobs/`                                                 | pg-boss behind a `JobQueue` interface, transactional `enqueue`, cron in `Europe/Berlin`         |
| `files/`                                                | file-system storage, `files.store`/`files.read`, safe delivery headers                          |
| `numbering/`                                            | gap-free number ranges with a row lock                                                          |
| `crypto/`                                               | `SecretKeyring` (AES-256-GCM envelope), `secrets` service, `reseal`                             |
| `auth/`, `workspaces/`, `instance/`, `security-events/` | sign-in, sessions, tokens, members and invitations, instance administration                     |
| `mail/`, `mailer/`                                      | mail targets and policy, SMTP transport, IMAP reader, system mail                               |
| `ai/`                                                   | the AI port (`AiProvider`), capabilities, policy for provider addresses                         |
| `net/`                                                  | address checks and pinned fetch (SSRF protection)                                               |
| `csv/`, `export/`, `activities/`                        | CSV writer with formula defusing, table reader for exports, activity writer                     |
| `testing/`                                              | test-only: test bed with real PostgreSQL and pg-boss, probe module                              |

---

## 6. Event system (the central extension point)

**Outbox pattern.** A service writes its business data and the event in the **same transaction**
(`outbox_events`). A dispatcher in the worker hands the events to all registered handlers –
**at least once**; handlers are idempotent (`event_deliveries` records handler and event).

```ts
// packages/contracts/src/events/invoices.ts (shape)
export const InvoiceFinalized = defineEvent(
  'invoice.finalized',
  1,
  z.object({
    invoiceId: idSchema,
    // … IDs and a few key values
  }),
);
```

- Events are **versioned**; the payload is a Zod schema in `packages/contracts`. Names are
  `<module>.<what_happened>` in the past tense.
- Events carry IDs and a few key values – never whole records and never secrets.
- The audit handler subscribes to everything and writes the log; `search` and `allocation` keep
  their indexes and suggestions up to date from events; **webhooks** are just another handler
  that sends events to the outside (settings and the API access itself are never sent).

How future features attach without changing core modules:

| Extension             | Hooks into                                     | Does                                 |
| --------------------- | ---------------------------------------------- | ------------------------------------ |
| AI receipt reading    | `file.stored`, `receipt.draft_created`         | suggests fields                      |
| AI matching           | `bank.imported`, `receipt.finalized`           | suggests allocations                 |
| Dunning               | `invoice.finalized` + cron                     | schedules reminders                  |
| CRM / lead generation | `contact.created`, `invoice.paid`, `mail.sent` | pipeline, activities, customer value |
| Integrations          | all events                                     | webhooks, external API               |

---

## 7. AI layer

The core knows only **capabilities** as interfaces. Each capability has a rule-based first
implementation; a model can be put next to it.

| Capability (register name) | Without AI                                    | With AI                               |
| -------------------------- | --------------------------------------------- | ------------------------------------- |
| `receipt_extraction`       | read XRechnung/ZUGFeRD data, otherwise manual | a vision model reads the PDF or photo |
| `match_assist`             | scoring: amount, date, invoice number, IBAN   | the model ranks tied candidates       |
| `categorization`           | rules: counterparty → category                | suggestion from the booking text      |
| `text_draft`               | text templates with placeholders              | draft for a mail or a reminder        |

(`apps/api/src/kernel/ai/capabilities/`; the rule-based matching is in `packages/domain/src/matching`.)

**Binding rules:**

- Every result is stored as a suggestion: capability, source (`rule` or `model:<id>`),
  confidence, reference to the input, status (`open`, `accepted`, `rejected`).
- Accepting and rejecting is stored – later the basis for rules and prompts.
- External AI calls can be switched off **per capability**, need an explicit agreement for the
  target address, have a monthly limit and are logged without content (`ai_calls`), because
  receipt data leaves the system.
- The provider sits behind `AiProvider` (first implementation: the Claude API; locally operated
  models are possible). A provider has no tools: it gets a request and must answer in a fixed
  schema, or there is no answer.
- Order when reading a receipt: structured e-invoice (deterministic) → the user's rules → AI. AI
  is the last stage, never the only one. If a stage fails or is switched off, the receipt stays a
  draft in the inbox – nothing is lost and nothing is created twice (message ID + file hash).
- Only a rule with `auto_apply` may book without a person; even then the entry appears in the
  work list as "done automatically" and can be undone.

### MCP and API

- The MCP server (`apps/api/src/mcp`, endpoint `/api/v1/mcp`) is a thin adapter: each tool calls
  the same route as an HTTP request would, **with the caller's own token**, and so goes through
  the same checks – scopes, role, validation, rate limit, business rules. There is no second copy
  of the business logic. See [mcp.md](mcp.md).
- Tokens (`api_tokens`, stored only as a hash) carry scopes: `read`, `draft` (create and change
  drafts), `finalize`, `send`, `bank` (confirm sure allocations). New tokens default to `read`.
  Finalizing and sending from an assistant is a deliberate grant. Every call is logged with
  token and tool. See [api.md](api.md).
- This works because business logic lives in services that receive a `Ctx` – never in route
  handlers. The actor of a `Ctx` is a `user`, an `api_token` or a `job`.

---

## 8. Preparation for CRM / lead generation

Nothing of this is built, but these decisions avoid a later rebuild:

- `contacts` is the shared master-data module. A contact has a list of **roles** (`customer`,
  `supplier`, `lead`, …), not a fixed type, and a `custom_fields` JSON column.
- There is a generic **activity timeline** (`activities`: reference to any entity, kind, time):
  sending an invoice, a payment and later calls, notes and lead steps show up uniformly.
- A later `crm` module would bring its own tables (pipelines, deals, sources) and consume only
  events and `contacts/public.ts`.
- Input from outside (website form, ads) would run through its own, separately secured ingress
  module with API keys – separate from the session auth of the app.

---

## 9. API conventions

- Base `/api/v1/<module>/…`, JSON, typed through `hono/client` in the web app. A machine-readable
  description is at `GET /api/v1/openapi.json`.
- Every route validates params, query and body with Zod and has a typed response.
- Errors are one object (`code`, `message`, `details`, `requestId`). Business errors have stable
  codes (`INVOICE_ALREADY_FINALIZED`).
- State-changing requests accept an `Idempotency-Key` (important for "finalize" and "send").
- Money is always an integer in cents plus a currency code; dates are ISO strings; instants are
  UTC.
- Lists use cursor pagination; filters and sorting are validated query parameters.
- State changes are actions of their own (`POST /invoices/:id/finalize`), never a free overwrite
  of a status field.

---

## 10. Frontend architecture

- The **app shell** (sidebar, header, command palette, notifications) loads the module manifests;
  navigation is built from them. Every entry names its group – overview, sales, documents and
  bank, taxes, master data, manage – and the shell orders the sidebar group by group.
- **Server state** lives only in TanStack Query; there is no global client store for business
  data.
- **Forms** use the Zod schemas of `packages/contracts`.
- The **UI library** (`apps/web/src/ui`) is the only source of colors, spacing, typography and
  building blocks, built with Tailwind on generated design tokens. Business modules do not build
  basic components and do not style anything themselves. Order: reuse → compose → extend by
  variant or prop → only then build new. Rules: [conventions.md](conventions.md) (UI section),
  enforced by lint.
- **Three levels:** `primitives` (button, field, dialog …) → `patterns` (table, page header,
  suggestion card …) → `layouts` (the five page types).
- **Keyboard first:** command palette (⌘K), shortcuts for the main actions, lists usable by
  keyboard.
- **i18n-ready:** texts live in resource files (German only for now); numbers and dates through
  `Intl` with `de-DE`.

---

## 11. Cross-cutting topics

- **Jobs:** mail sending, PDF generation, recurring invoices, import processing and the inbox
  fetch run in the worker. Each job is idempotent, retries are limited (backoff), and a failure
  stays visible in the UI.
- **Files:** upload → type check by content → SHA-256 → file store. The database holds metadata
  only. Delivery only through authenticated routes.
- **PDF:** when a document is finalized the PDF is created **once**, stored and hashed. What is
  shown and sent is always **that** file, never a recalculation.
- **Time:** an injectable clock (`ctx.clock`) – needed for tests of due dates and recurring runs.
  Business date logic uses the time zone `Europe/Berlin`.
- **Observability:** structured logs with a `requestId` (without personal content), a health
  check, an overview of failed jobs.
- **Decisions** are recorded as short ADRs in [`docs/adr/`](adr/).

---

## 12. Test strategy

| Level       | What                                                                                       | Tool                    |
| ----------- | ------------------------------------------------------------------------------------------ | ----------------------- |
| Unit        | `packages/domain`: money, numbers, due dates, EÜR, matching                                | Vitest                  |
| Integration | services against a real PostgreSQL, including immutability triggers and tenant separation  | Vitest + Testcontainers |
| Contract    | every route validates request and response against `contracts`                             | Vitest                  |
| E2E         | create invoice → finalize → send → import CSV → allocate → EÜR                             | Playwright (`e2e/`)     |
| Reference   | EÜR result against an anonymised fixture                                                   | Vitest                  |
| Security    | every route without a session = 401, foreign workspace = 404 (generated from the registry) | Vitest                  |

---

## 13. Deliberately not in the core

Direct ELSTER transmission, the VAT pre-return, double-entry bookkeeping and balance sheets,
payroll, inventory, cash-register rules (KassenSichV). The structure does not rule any of them
out – each would be a module of its own.
