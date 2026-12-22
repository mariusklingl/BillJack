# Contributing

Thanks for your interest in BillJack. Please read the [code of conduct](CODE_OF_CONDUCT.md)
first; security problems go through the [security policy](SECURITY.md), not through issues.

## Setup

See the [README](README.md): Node 24, pnpm 12 via Corepack, Docker.
Before you open a pull request, all of these must pass:

```sh
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
```

## Where the rules are written down

| Document                                           | What it covers                                                                                   |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| [`docs/conventions.md`](docs/conventions.md)       | the rules for code, tests, database, Git and the UI library, plus the glossary of business terms |
| [`docs/architecture.md`](docs/architecture.md)     | how the system is built: modules, events, kernel, AI layer, MCP server                           |
| [`docs/data-model.md`](docs/data-model.md)         | the tables and what protects them                                                                |
| [`docs/business-rules.md`](docs/business-rules.md) | the business rules with their `R-…` IDs and where they are implemented                           |
| [`docs/features.md`](docs/features.md)             | the feature list with the IDs (`INV-20`, `RCP-13` …) that comments and tests use, and its status |
| [`docs/security.md`](docs/security.md)             | the security rules every change must keep, and the known limitations                             |

Read `docs/conventions.md` before your first change.

## Architecture in short

- **Modular monolith.** Each business module lives in `apps/api/src/modules/<name>/` (and
  mirrored in `apps/web/src/modules/<name>/`) with the same files: `module.ts`, `routes.ts`,
  `service.ts`, `repo.ts`, `events.ts`, `public.ts`.
- **Module boundaries are enforced by lint.** A module imports another module only through
  its `public.ts` or reacts to its events. `packages/domain` is pure logic and imports nothing
  from `apps/`, `packages/db` or `packages/pdf`. Rules: `packages/config/eslint/boundaries.js`.
- **Contract first.** API schemas and events are Zod schemas in `packages/contracts`; tables
  are Drizzle schemas in `packages/db`.
- **Money is an integer in cents.** Never a float.
- **Finalised means immutable.** Invoices, receipts, bank lines and the audit log are
  corrected by reversal entries, never by update or delete.

## Code style

- TypeScript `strict`; no `any`, no `@ts-ignore`; named exports.
- Identifiers, comments and commit messages in English; user-facing texts in German.
- Files `kebab-case.ts`, React components `PascalCase.tsx`, tests `*.test.ts` next to the code.
- Commits: `feat(scope): …`, `fix(…)`, `test(…)`, `refactor(…)`, `docs(…)`, `chore(…)`.

## Secret scan before each commit

The CI scans the full history with [gitleaks](https://github.com/gitleaks/gitleaks) – but by then
a secret has already left your machine. Catch it earlier with the optional pre-commit hook
(nothing to install for the project; it uses gitleaks if you have it):

```sh
ln -s "$PWD/scripts/pre-commit-secret-scan.sh" "$(git rev-parse --git-path hooks)/pre-commit"
```

The hook scans the staged changes with the rules in `.gitleaks.toml` and refuses files under the
maintainers' internal folders. Without gitleaks it says how to install it and lets the commit
pass. Exceptions in `.gitleaks.toml` are for published test material only – never for a real
secret; rotate a leaked one instead.

## Tests and data

- Business logic in `packages/domain`: fast unit tests.
- Services: against a real PostgreSQL via Testcontainers (`@billjack/db/testing`), no DB mocks.
- **Only invented data.** Use the fixtures in `packages/db/fixtures` (sample workspace
  "Nordlicht Webstudio"). E-mail addresses end in `.example`, IBANs start with `DE00`,
  domains are `*.example`. Never commit real customer, bank or personal data.

## Dependencies

New dependencies need a reason (widely used, maintained, necessary) and a permissive license
(MIT, Apache-2.0, BSD, ISC); `pnpm licenses:check` enforces this. Versions are pinned in the
`catalog` of `pnpm-workspace.yaml`; install scripts of dependencies are disabled.

## Versions and releases

BillJack has one version. It lives in the root `package.json`; every workspace package carries
the same one, the API and the MCP server report it, and the published images are tagged with
it. `pnpm version:check` (also in CI) fails when a `package.json` differs.

A release:

1. `pnpm version:set 1.2.3` writes the version into every `package.json`; commit this.
2. Tag that commit `v1.2.3` and push the tag.
3. The workflow `release-images.yml` checks that tag and `package.json` agree, builds the three
   images for amd64 and arm64, scans them and publishes them in the GitHub Container Registry.
