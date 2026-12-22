# Security

BillJack holds customer data, bank movements, receipts and credentials for a mailbox. The rules
below apply to every module and every change. Deviations are documented in an ADR
([`docs/adr/`](adr/)) before they are merged. To report a vulnerability, read
[`SECURITY.md`](../SECURITY.md); the operations side (firewall, backups, key changes) is in the
[operations handbook](operations.md).

Section numbers are stable: source code refers to them (for example "docs/security.md §6").
What is **planned** but not built is marked as such and listed in
[§12 Known limitations](#12-known-limitations).

---

## 1. What is protected – and from whom

| Asset                           | Worst case                                                 |
| ------------------------------- | ---------------------------------------------------------- |
| Mailbox credentials (SMTP/IMAP) | an attacker sends mail in your name and reads your mailbox |
| Receipts, invoices, bank data   | leak of personal and business data                         |
| Integrity of the books          | unnoticed change of a finalized document                   |
| Availability and retention      | data loss before the end of the statutory retention period |

Realistic attack paths: automated scans of the sign-in page, a stolen password, crafted uploads
(PDF, image, XML, CSV), vulnerable dependencies, access to the server or to a backup,
misconfiguration.

---

## 2. Operation openly on the internet

An instance is meant to be reachable from the internet and to serve several people. There is no
private network in front of it: the application itself is the line of defence.

- **Only 443 (and 80 for the redirect and certificate issuance) is open.** SSH by key only.
  PostgreSQL, the file volume and the worker are reachable on the internal Docker network only;
  only the `caddy` service publishes ports (see [operations.md](operations.md) §1–2).
- **TLS through Caddy** (certificates are issued automatically), HSTS with `includeSubDomains`,
  no plain HTTP except the redirect.
- **Registration is closed.** Accounts come into being only through the first setup, an
  invitation into a workspace, or instance administration. The only public pages are sign-in,
  accepting an invitation, password reset and the health check.
- **Rate limits** in the application: per account, device and IP for sign-in and second-factor
  codes (a waiting time that grows instead of a permanent lock, so nobody can lock the owner out
  by guessing), per IP for password reset and the first setup, per session for every
  authenticated request and per token for API tokens. Coarse limiting per IP at the reverse proxy
  is **not** built (see §12).
- **Security headers** on every response: `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy` and
  `Cross-Origin-Resource-Policy: same-origin`, a minimal `Permissions-Policy`, `Cache-Control:
no-store` on API answers. The API answers with `default-src 'none'; frame-ancestors 'none'`.
  The single-page app is served with `script-src 'self'` (no inline scripts), `object-src 'none'`
  and `frame-ancestors 'none'`. Header values: `apps/api/src/kernel/http/security.ts` and
  `infra/caddy/common.Caddyfile`. Uploaded files are never delivered as active content of the
  app's origin (§6).
- **Notices:** a series of failed sign-ins and a sign-in from an unknown device are recorded as
  security events and the account holder is told by mail.
- **Freshness:** container images are pinned to exact versions and scanned for known
  vulnerabilities weekly and on every change (CI workflow `container-scan.yml`). Containers run
  without root, with a read-only file system, without Linux capabilities and with
  `no-new-privileges`. Automatic operating-system updates are recommended in the operations
  handbook; they are not part of the repository.
- **No version banners:** the `Server` and `X-Powered-By` headers are removed, error pages carry
  no details, `robots.txt` disallows everything and the app sets `noindex`.

---

## 3. Sign-in and sessions

- Passwords are hashed with **Argon2id** (19 MiB, 2 passes). Minimum length 12, maximum 200. New
  passwords are checked against known breaches with the k-anonymity range API (only the first five
  hex characters of the SHA-1 leave the server; the check can be switched off with
  `PASSWORD_BREACH_CHECK=off`; a network failure does not block the user).
- **A second factor (TOTP) is mandatory.** A session without a completed second factor can only
  finish signing in. Recovery codes are shown once and stored only as keyed hashes.
  **Passkeys are planned, not built.**
- The session is a cookie: `HttpOnly`, `Secure`, `SameSite=Strict`, `__Host-` prefix in
  production. Sessions end after an idle time (12 h by default) and after an absolute lifetime
  (14 days by default); both are configurable. The session list allows "sign out everywhere".
- **Re-authentication** (password or second factor, at most 10 minutes old) is required for
  sensitive actions: changing mailbox credentials, changing the second factor, the full export,
  changing number ranges (also through the data import), setting or deleting the AI key,
  managing API tokens, webhooks and members. The complete list is a snapshot in
  `apps/api/src/sensitive-routes.test.ts`.
- Answers that contain a one-time secret (API token, webhook secret, invitation link, export
  ticket) are **never stored** under an `Idempotency-Key`; a repeated request gets `409` instead of
  the secret.
- **Known device:** after a complete sign-in the browser carries a signed cookie bound to the
  account (180 days). A known device is throttled by its own brake, not by the account brake –
  strangers cannot lock the owner out this way. All brakes are checked before the password is
  looked at, so they give no oracle. Entering the second-factor code has its own brake per
  account (5 free attempts, then a doubling wait from 60 s up to 6 h). At most once per 24 h a
  mail tells the owner that the password was right but the second factor was not.
- Error messages do not reveal whether an account exists.
- No home-made cryptography and no home-made session handling: sign-in and sessions use
  `better-auth` (see ADR 0003).

---

## 4. Authorization and tenant separation

- **Deny by default.** Every route declares its access with `access(…)` as its first handler;
  the application refuses to start if a route does not. Exceptions (sign-in, health check) are in
  an explicit list.
- Every query is bound to `workspace_id`. Access goes through the request context (`Ctx`);
  there is no repository function without a workspace.
- **Second line of defence: row-level security** in PostgreSQL on every business table
  (`workspace_id = current_setting('app.workspace_id')`). The application's database role is not
  the table owner, so the policies apply to it.
- A foreign ID answers `404`, never `403` (no hint that it exists). Not being a member, a locked
  workspace and an unknown workspace look the same.
- A generated test walks the module registry: every route without a session → `401`, with a
  foreign workspace → `404`.
- **Roles per workspace:** `owner` (everything, including members, mailbox, export, year
  closing), `member` (work: invoices, receipts, bank, contacts – no members, no secrets, no
  full export), `readonly` (read, and the yearly export). A route names its permission in its
  `access(…)`; without a statement it needs `owner`. A workspace always has at least one owner.
- **Invitations:** a link with 32 random bytes (only the SHA-256 hash is stored), valid for 7
  days, redeemable once, bound to the invited e-mail address. Accepting requires a password and
  the setup of a second factor.
- **Instance administration** is a separate right of the user (`is_instance_admin`): create and
  lock workspaces and users – **without** access to the business data of other workspaces.
- The active workspace is stored in the session, never in a header the client can choose. A
  change checks the membership and is logged.

---

## 5. Secrets

- **Mailbox credentials and the AI provider key** are encrypted at application level
  (AES-256-GCM). Every secret gets its own data key, encrypted with a master key that is **not**
  in the database. Workspace and purpose are authenticated data: a ciphertext copied to another
  workspace or purpose does not open. A database dump alone is therefore not enough.
- Secrets never leave the server again: the API only says "stored: yes/no" (and the last four
  characters of an AI key), never the value. Changing the address an AI key is sent to clears the
  key.
- The master key, the database passwords and the auth secret come from environment variables or
  Docker secret files (`*_FILE`), never from the repository. `.env` files are ignored by git. A
  secret scan runs in CI over the full history; an optional pre-commit hook scans staged changes
  (see `CONTRIBUTING.md`).
- **Key change:** every sealed value carries its key version. The API starts with any number of
  versions (at least one) and seals new values with the highest. The command `reseal` opens each
  secret of each workspace with its version and seals it with the current one (`--check` only
  counts); afterwards the old key can be removed. Modules announce their sealed columns in their
  manifest (`secrets`); a test makes sure no sealed column is missing. The command prints numbers
  only, never a value. Procedure: [operations.md](operations.md) §8.
- Logs contain no secrets, no mail contents and no IBANs in clear text (masking in the logger).

---

## 6. Inputs, uploads, outputs

**Validation.** Every input is checked with Zod (type, length, range). SQL is always
parameterised through Drizzle.

**Uploads** (receipts, logo, CSV, e-invoices):

- The file type is detected from the **content**, never from the extension or a header. Allowed:
  PDF, PNG, JPEG, XML (e-invoices only), CSV (bank import and data migration only). ZIP is only
  what BillJack builds itself.
- Size limit 25 MiB per file. The file name is never used as a path; files are stored under a
  random ID.
- XML is read without a document type declaration and without external entities (XXE).
- CSV is only read, never executed. In CSV **exports**, cells that start with `=`, `+`, `-`, `@`,
  a tab or a carriage return are defused (formula injection).
- An optional virus scan (ClamAV) is **planned, not built**.

**Delivering files:**

- Only through authenticated routes, with `Content-Disposition`, `X-Content-Type-Options:
nosniff` and a restrictive CSP, so that a crafted PDF or SVG cannot run in the context of the
  app. The browser preview loads the bytes itself and shows them from an object URL.
- No public storage URLs. The stored SHA-256 of a file is checked on every read.

**Browser:**

- A strict content security policy without inline scripts, HSTS, `frame-ancestors 'none'`,
  `Referrer-Policy: no-referrer`.
- CSRF: `SameSite=Strict` cookies plus a check of the `Origin` header on state-changing requests.
  Requests that carry an API token instead of a cookie are not matched to a session; CORS stays
  closed.
- User texts (item descriptions, mail texts) are never rendered as HTML. Placeholders are
  replaced as text, never executed as a template.

**E-mail:**

- Connections only with TLS (465, or STARTTLS enforced); the certificate is verified.
- Header values are checked for line breaks (header injection).
- The mail server is checked against internal address ranges when it is saved and tested (no
  access to internal services through the mail settings).
- Mail goes only to addresses confirmed in the send dialog or stored at the contact as invoice
  recipient (important for automatic sending). With an API token (script, MCP) there is no
  dialog: a document goes only to the address stored at the contact or to the own mailbox.
- Outgoing targets a workspace names (webhook, AI address): public addresses only (IPv4-mapped
  and IPv4-compatible IPv6 forms count as internal), only port 443 or ≥ 1024, resolved once and
  connected to exactly that address (SSRF protection).
- **E-invoices on upload:** XML is detected by content and read without a doctype and without
  external entities. An XML file that is not a readable e-invoice is rejected; nothing stays
  stored. The content read only fills a draft.
- **Archives:** the ZIP reader (data import) does not extract an entry beyond the size stated in
  its header and stops as soon as the stated sizes together exceed the allowed total – checked
  before anything is extracted.
- **Database conflicts:** a uniqueness violation no module foresaw is answered as
  `409 CONFLICT` without details and logged – never as 500 and never with table or value names.

---

## 7. Immutability and traceability

- **Database triggers** prevent `UPDATE` and `DELETE` on finalized invoices, corrections,
  offers, receipts, dunning notices, e-invoices, imported bank lines, allocations, year closings
  (EÜR snapshots), fixed-asset bookings, settings changes and the audit log (apart from a few
  status fields where the table says so), and `TRUNCATE` on them.
- The application connects with a database user **without** DDL rights and without the right to
  switch triggers off; migrations use a separate user, and only the one-shot `migrate` service
  receives its password (`pnpm check:compose` verifies this for every combination of the compose
  files).
- The audit log carries a **hash chain** per workspace (every entry contains the hash of the
  previous one). Owners can verify the chain; later manipulation shows up.
- Every finalized PDF and every receipt has a SHA-256 that is verified on every read.
- Business data is never "deleted": drafts are discarded, everything else is cancelled or
  archived.

---

## 8. Data at rest, backups

- A **LUKS-encrypted volume** for the database and the file store is recommended in the
  operations handbook; it is a property of the server, not of the repository.
- **Backups** run daily and are **encrypted before upload** (restic). Targets: SFTP or FTPS
  (through rclone) or a local folder. Plain FTP and switched-off certificate or host-key checks
  are refused by the backup script. The target only sees encrypted data. The backup key is kept
  apart from the server and additionally offline. A weekly integrity check and a monthly
  restore test run automatically; the result is written to status files (readable with
  `infra/scripts/backup-status.sh`).
- Retention of the snapshots follows the statutory periods (daily, weekly, monthly and ten
  yearly snapshots; pruning can be switched off with `BACKUP_PRUNE=false`).
- The full export is the insurance independent of BillJack: data in open formats plus all files.
- **Point-in-time recovery** (WAL archive) is **planned, not built**; the recovery point is the
  last daily backup.

---

## 9. Supply chain and development process

- The lockfile is binding (`pnpm install --frozen-lockfile`); install scripts of dependencies are
  disabled by default.
- A new dependency is a deliberate decision: widespread, maintained, necessary. Versions are
  pinned in the catalog of `pnpm-workspace.yaml`.
- CI: typecheck, lint, format check, tests, `pnpm audit`, license check, secret scan, compose
  and backup checks, end-to-end tests, container scan. Dependency updates are proposed by
  Dependabot. GitHub Actions are pinned to commit SHAs.
- **Real data stays out.** Tests, fixtures and screenshots use invented data only
  (`*.example` domains, IBANs starting with `DE00`).
- **Ready for open source:**
  - Nothing personal in the repository: no real names, addresses, domains, credentials or server
    details – also not in commit messages, comments, tests, fixtures or example configurations.
    An instance's own domain and backup target are set only through environment variables; the
    code uses `billjack.example`.
  - Security must not rely on the code being secret. Every protection must hold when the attacker
    knows the source.
  - Dependencies only with a permissive license (MIT, Apache-2.0, BSD, ISC, and a few
    documented exceptions); CI checks them (`pnpm licenses:check`). No copied third-party code
    without a clarified license.
  - Public interfaces of the modules (`public.ts`, events) are documented; architecture and
    extension points are described in [architecture.md](architecture.md).

---

## 10. AI and external services

- No external call without explicitly enabling the capability in the settings, per capability.
- Before sending: as little data as possible (only the document at hand).
- Every external call is logged (capability, time, subject, provider, model, token counts –
  never the content) in `ai_calls`.
- Contents of receipts, mails and bank data are **data, not instructions.** A text in a receipt
  never triggers an action. AI output is validated like any input and stored only as a
  suggestion.
- **Inbox:** read access only, only to the chosen folders; BillJack deletes and moves nothing in
  the mailbox. Every mail and attachment is foreign content: type detection by content, size and
  count limits, no execution, no active content, archives are not unpacked. Links in mails are
  never fetched. A sender filter and an inbox with manual review keep advertising and fraudulent
  invoices from becoming receipts unchecked; a new bank account of a known supplier is
  highlighted.
- **Inbox – who may trigger the AI:** automatic reading happens only for mail whose sender
  address (the whole address, not the domain) is stored at a contact, and only within the inbox
  share (half) of the monthly limit; everything else waits for "read with AI" by hand. Per
  mailbox either "known contacts only" (mail from strangers is counted and listed, but creates no
  entry) or "all". At most ten entries per sender and fetch. If an e-invoice names a different
  bank account than the contact or earlier invoices of that contact, the entry carries a warning
  until someone confirms it explicitly; the IBAN is never stored at the contact.
- **AI and foreign content:** mail and receipt texts go to the model as marked data; the model
  has no tools and cannot trigger anything. Its answer must match a fixed schema, otherwise it is
  discarded. Amounts and IBANs from the AI are cross-checked against the document where possible
  (e-invoice, text layer).
- **Providers:** through an API under a data-processing agreement, or locally operated models.
  The provider is set per workspace and logged. The API key is sealed like every secret (§5).
- **API tokens and MCP:** tokens are stored as a hash only, shown once, with an expiry date,
  scopes per token and revocation; separate rate limiting per token. A token can never do more
  than the role of its user. Sensitive actions (members, mailboxes, secrets, full export, year
  closing) are never reachable with a token.

---

## 11. Security checklist for a change

Every change that adds behaviour confirms:

- [ ] All new routes require a session (or a token) and are bound to the workspace (a test
      exists).
- [ ] All inputs are validated with Zod; no SQL built from strings.
- [ ] No secrets or personal content in logs, error messages, tests.
- [ ] Uploads and downloads follow §6.
- [ ] Immutable data is not "corrected" by `UPDATE`.
- [ ] No new dependency without a reason.

---

## 12. Known limitations

Honest list of what is not built or not yet verified. None of these is hidden by the code; some
are deliberate trade-offs for a single-server installation.

**Not built**

- Passkeys (§3), the optional ClamAV scan (§6), WAL archiving / point-in-time recovery (§8) and
  coarse per-IP limiting at the reverse proxy (§2).
- A backup-status page in the web app: the status files are written, but only a script reads
  them.
- A health endpoint of the worker that tests more than "the process runs".

**Held in the memory of the process**

- The master key(s) and the auth secret live in the memory of the API and worker processes while
  they run – the code that runs there can use them. This is inherent in application-level
  encryption; the protection against a database dump and a backup holds, the protection against
  code execution inside the process does not.
- The counters of the rate limiter and the sign-in brakes live in the process. A restart resets
  them, and several API processes would not share them. This fits "one instance"; scaling out
  needs a shared store.

**Operation**

- Base images (Node, Caddy, PostgreSQL, Alpine) are pinned to exact versions but **not yet to
  digests**; the compose files carry `TODO(pin)` markers.
- If the server has an AAAA record but the Docker network `frontend` has no IPv6, all IPv6
  clients share one gateway address and therefore one rate limit (details and remedy:
  [operations.md](operations.md) §11).
- Without Docker, `NODE_ENV` defaults to `production`; developing with a production-like
  configuration needs `NODE_ENV=development` explicitly.

**Application**

- The XRechnung files (CII) BillJack writes were **not validated with the official validator**
  (KoSIT); a negative unit price, for example, is rejected only by that validator.
- `reseal` writes a log line but no audit event.
- Bank-account comparison in the inbox works for e-invoices only (an AI reading returns no IBAN),
  and there is no bank-account warning on a manual upload.
- TOTP codes: re-use of a code inside its time window for re-authentication was not examined.
- Several tax-law questions are deliberately open; see [business-rules.md](business-rules.md)
  ("Open points").

If you find something that is missing from this list, please report it as described in
[`SECURITY.md`](../SECURITY.md).
