## What and why

<!-- One or two sentences. Link the issue if there is one. -->

## How it was checked

<!-- Which tests cover it? Anything you tried by hand? -->

## Checklist

- [ ] `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` pass
- [ ] Only invented data in code, tests, fixtures and screenshots
- [ ] Money is an integer in cents; nothing finalised is changed or deleted
- [ ] Every new route declares its access (`access(...)` first) and validates its input
- [ ] A rule that calculates or blocks has an ID (`R-…`) and a test that names it
- [ ] No new dependency – or it is explained below (purpose, licence, maintenance)
