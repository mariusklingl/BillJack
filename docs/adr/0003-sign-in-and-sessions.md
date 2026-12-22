# ADR 0003 – Sign-in and sessions: better-auth behind own routes

- Status: accepted

## Context

BillJack runs openly on the internet with several workspaces per instance. Sign-in must use
a vetted library (no home-grown crypto or session handling, docs/security.md §2) and the
second factor is mandatory. better-auth brings password sign-in, sessions and a TOTP plugin.
Its HTTP handler, though, returns the session token in JSON bodies, refreshes sessions by its
own wall clock and decides the cookie names itself – which conflicts with "no tokens in
responses", the injected clock of the tests and the `__Host-` cookie in production.

## Decision

1. **better-auth without its handler.** Only `auth.api.*` is called, from our own Hono routes
   under `/api/v1/auth/*` with our own Zod schemas. JSON bodies of better-auth never reach the
   client; only its `Set-Cookie` headers are forwarded. Each step sees only the cookie it needs
   (the sign-in challenge cookie or the session cookie). Sign-up, e-mail change and account
   deletion are disabled; better-auth's own rate limiter is off (ours applies).
2. **Second factor before any access.** A session counts as verified only when the user has a
   confirmed TOTP and `sessions.authenticated_at` was set by a TOTP or recovery-code step (a
   `databaseHooks.session.create.before` hook sets it for exactly those endpoints). Before
   that, the session can only set up and confirm the second factor. Confirming replaces the
   session (new session ID).
3. **Lifetimes enforced by the kernel.** better-auth's `expiresIn` is the absolute lifetime and
   refresh is disabled. The kernel resolver checks idle time (`updated_at`, touched at most
   once a minute) and absolute lifetime (`created_at`) against the runtime clock and deletes
   ended sessions. Administrative session updates keep `updated_at`.
4. **Recovery codes hashed.** better-auth's `storeBackupCodes` hook stores HMAC-SHA-256 hashes
   (keyed with `AUTH_SECRET`) instead of encrypted codes; verification compares hashes.
5. **Throttling outside better-auth.** A per-account brake (4 free failures, then 30 s doubling
   up to 15 min) and a per-address brake run in the API process (in memory, like the 0.2a
   rate limiter). The account key is a hash of the lowercased address, so unknown and known
   accounts are braked alike and nothing about the address is stored.
6. **Instance administration in the system scope.** Its services take a `SessionCtx` and write
   through the system unit (`runAsSystem`) and `writeOutboxEvent`, never through a workspace
   `Ctx`, so row-level security keeps business tables out of reach.
7. **System mail as sealed jobs.** Mails are enqueued in the same transaction as the change
   that causes them; the job payload is sealed with the secrets keyring, so reset and
   invitation links never sit readable in the job table. The worker sends over SMTP with TLS
   enforced (plain SMTP only to a loopback mail catcher in development).

## Consequences

- The web app talks to our routes only; better-auth's client library is not used.
- Throttle state is per process: several API processes multiply the allowance (same as the
  0.2a rate limiter). A shared store is a later step if BillJack scales out.
- better-auth stamps `expires_at` of sessions and verification values with the wall clock; the
  kernel's own checks use the runtime clock. Tests that age reset links move `expires_at`.
