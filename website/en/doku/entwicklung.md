---
title: Development and contributing
description: How BillJack is built – a modular monolith in TypeScript with Hono, React, PostgreSQL and Drizzle in a pnpm monorepo – and how to develop locally and contribute.
---

# Development

BillJack is a **modular monolith** in TypeScript: one deployment, one database, but strictly separated business modules with their own public interface. New features hook into events instead of rewriting existing code.

## Stack

| Layer           | Choice                                                      |
| --------------- | ----------------------------------------------------------- |
| Language        | TypeScript (strict) everywhere                              |
| Monorepo        | pnpm workspaces + Turborepo                                 |
| API             | Hono on Node.js, validation with Zod                        |
| Database        | PostgreSQL, Drizzle ORM, migrations as SQL                  |
| Background jobs | pg-boss – queue and schedules inside PostgreSQL, no Redis   |
| Authentication  | better-auth: Argon2id, TOTP, sessions                       |
| Frontend        | React, Vite, TanStack Router and Query, Tailwind CSS, Radix |
| PDF             | @react-pdf/renderer behind a replaceable interface          |
| Tests           | Vitest, Testcontainers with a real PostgreSQL, Playwright   |

## Layout

```
apps/api           Hono server and background worker
apps/web           React frontend
packages/contracts Zod schemas for API and events (“contract first”)
packages/domain    pure business logic without I/O: money, numbers, EÜR, matching
packages/db        Drizzle schema, migrations, made-up sample data
packages/pdf       document templates and renderer
infra/             Docker Compose, Caddy, backup
website/           this website (VitePress)
```

## Rules the code enforces

- **Module boundaries:** a module only uses another one through its `public.ts` or through events. ESLint checks this.
- **Contract first:** schemas for API, events and tables exist before the implementation.
- **Money is an integer in cents.** No floats.
- **Finalised means immutable:** corrections happen by cancellation or reversal entries, enforced by database triggers.
- **Business rules have IDs** (`R-…`) and a test carrying that ID.
- **Events via an outbox:** business data and event are written in the same transaction and delivered at least once.

## Running locally

Requirements: Node.js 24, pnpm 12 via Corepack, Docker.

```sh
git clone https://github.com/__REPO__.git billjack && cd billjack
corepack enable
cp .env.example .env && pnpm install
docker compose -f infra/docker-compose.dev.yml up -d && pnpm db:migrate
pnpm db:seed   # made-up sample workspace
pnpm dev
```

The web app then runs at `http://127.0.0.1:5173`, the API at `http://127.0.0.1:3000`, and you can see captured e-mails in Mailpit at `http://127.0.0.1:8025`. All ports are bound to `127.0.0.1` only.

## Before a pull request

```sh
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
```

- Identifiers, comments and commit messages in English; interface texts in German.
- Commits in the style `feat(scope): …`, `fix(…)`, `docs(…)`.
- **Made-up data only** in tests and examples: e-mail addresses on `.example`, IBANs starting with `DE00`.
- New dependencies need a reason and a permissive licence (MIT, Apache-2.0, BSD, ISC); `pnpm licenses:check` verifies this.

The detailed rules are in [`CONTRIBUTING.md`](__REPO_URL__/blob/main/CONTRIBUTING.md), architecture decisions in `docs/adr/`. The technical documentation (architecture, security, data model, business rules) is linked from [For developers](/en/doku/fuer-entwickler).

## This website

The website lives in `website/` and is built with VitePress:

```sh
pnpm --filter @billjack/website docs:dev   # http://localhost:5199/billjack/
pnpm --filter @billjack/website build
```

Improvements to the texts are welcome – every page has an “Improve this page on GitHub” link at the bottom.
