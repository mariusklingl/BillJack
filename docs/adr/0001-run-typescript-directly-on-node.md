# ADR 0001 – Run the API as TypeScript directly on Node

- Status: accepted

## Context

API and worker are TypeScript. Options: compile with `tsc`/a bundler, use a loader such as
`tsx`, or use Node's built-in type stripping (stable in Node 24).

## Decision

API, worker and database scripts run `.ts` files directly with `node` (type stripping).
Consequences for the code, enforced by `tsconfig` (`erasableSyntaxOnly`,
`allowImportingTsExtensions`, `verbatimModuleSyntax`):

- relative imports carry the `.ts` extension;
- no TypeScript-only runtime syntax (`enum`, `namespace`, parameter properties) – use
  `as const` objects and union types instead;
- type-only imports use `import type`.

Workspace packages export their `src/*.ts` directly; there is no build step for them.
`apps/web` is built by Vite.

## Consequences

- No extra dependency (`tsx`), no build output to keep in sync, identical code in dev and
  production containers.
- `tsc` is used for type checking only (`noEmit`).
