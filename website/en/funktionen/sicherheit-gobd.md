---
title: Security, privacy and GoBD
description: Mandatory two-factor sign-in, encrypted secrets, immutable documents, a hash-chained audit log, roles, backups and retention periods – how BillJack protects your books.
---

# Security and GoBD

BillJack holds customer data, bank transactions, receipts and the credentials of your mailbox. The security rules therefore apply to every line of code. And because BillJack is open source, one principle matters most: **security must never depend on the code being secret.**

## Sign-in and sessions

- Passwords hashed with **Argon2id**, at least 12 characters, checked against known leaked passwords (only part of a hash leaves the server; can be switched off).
- **Two-factor sign-in is mandatory** – with an authenticator app and recovery codes.
- Session cookies with `HttpOnly`, `Secure`, `SameSite=Strict`; idle and maximum lifetime; session list with “sign out everywhere”.
- **Re-confirmation** (password and code, at most 10 minutes old) before sensitive actions: changing mailbox credentials and the AI key, creating or changing API tokens and webhooks, inviting or removing members or changing their role, changing number ranges, taking over data, drawing the full export and administering the instance.
- Sign-in attempts are limited with growing wait times instead of a permanent lockout. Error messages do not reveal whether an account exists. From an unknown device stricter brakes apply than from a device you have already signed in with: a browser that has completed a full sign-in gets a signed cookie and counts as a **known device** – strangers collecting failed attempts do not lock you out there. The code step is slowed down per account as well.
- **Notice e-mails:** if you sign in from a new device you get an e-mail to your address. If someone entered your password correctly but did not know the code, you get one too – at most one in 24 hours, without details the person trying chooses themselves.
- **Sign-up is closed.** Accounts are only created during initial setup, by invitation or by the instance administration.

## Permissions and separation

- **Deny by default.** Every route requires a session and is bound to a workspace; an automated test checks this for all routes.
- Roles per workspace: **owner**, **member**, **read-only**.
- Second line of defence: **row-level security** in PostgreSQL. Records of other workspaces come back as “not found”.
- The instance administration can create workspaces and lock workspaces and users – without access to other workspaces’ business data. It has no interface of its own yet: it runs through the API and requires re-confirmation.

## Secrets

Mailbox passwords, AI keys and webhook secrets are stored encrypted with **AES-256-GCM**, using a master key that is **not** kept in the database. A database dump alone is therefore not enough. The master key is versioned and can be rotated: one command re-seals all secrets with the new key, after which the old one can be removed ([Configuration](/en/doku/konfiguration#rotating-the-master-key)). The API only ever returns “stored: yes/no”, never the value. Logs contain no secrets and no IBANs in plain text.

## Uploads and browser

- File types are detected from the **content**; file names are never used as paths.
- XML is read without external entities and without a document type declaration; CSV exports neutralise formula characters.
- Files are only delivered through authenticated routes, never as active content of the app.
- Strict content security policy, `frame-ancestors 'none'`, origin check on state-changing requests.

## Outgoing connections

Webhook targets, your mailbox and the AI provider are addresses a workspace names itself. So that nothing in the internal network can be reached through them, the address is resolved once, every address behind it must be public, and BillJack connects to exactly that address – there is no second lookup. Targets in the private network, on loopback and on link-local addresses (such as a cloud provider’s metadata service) are refused. Webhooks go only via `https` to port 443 or a port from 1024 up and follow no redirects; mailboxes use ports 465, 587 and 993 (others only if you allow them in the configuration).

E-mails triggered by an API token go only to the address stored at the contact or to your own mailbox.

## Immutable and traceable (GoBD)

The GoBD are the German tax authority’s principles for electronic bookkeeping and record keeping.

- **Database triggers** prevent changing or deleting finalised invoices and receipts, imported bank rows and the audit log.
- The application uses a database user **without** schema rights; migrations use a separate one.
- The **audit log** is **hash-chained**: every entry contains the hash of the previous one. Later tampering becomes visible – under **Verlauf** (history), “Protokoll prüfen” (check the log) recomputes the checksums of all entries and says from which entry on the chain no longer matches.
- Every finalised PDF and every receipt carries a **SHA-256** hash.
- **There is no “delete” for business data:** drafts are discarded, everything else is cancelled or archived.
- **Retention periods:** every record carries its retention class (invoice, receipt, bank statement, business letter, EÜR). The periods – invoices, receipts and bank statements 8 years, books and closings 10 years, business letters sent 6 years – are counted from the end of the year in which the record was finalised, imported or sent; BillJack stores the end of the period with the record. BillJack never deletes business data automatically. Only sign-in security events, expired invitations and expired sessions are cleaned up by a daily job.
- **Traceability:** every EÜR figure can be followed back to its receipt. The tax status is versioned with its start date, and changes to settings appear in the **change log** (“Änderungsprotokoll” in the settings).
- **Data access for tax audits:** read-only access through the read-only role and the export (Einstellungen › Export): a full export with data as CSV and JSON, receipts, invoice PDFs and checksums, plus a year export “for your tax adviser”.

The procedure documentation describes how receipts are captured, processed and secured. A template is in the repository (`docs/verfahrensdokumentation.md`, in German); you fill it in and approve it yourself. More in the guide [GoBD for freelancers](/en/ratgeber/gobd-fuer-selbststaendige).

## Operations

- **Docker Compose** with hardened containers: no root, read-only file system, no extra privileges, pinned image versions. Only the web server is reachable from outside; TLS certificates are issued automatically.
- **Encrypted backups** with restic to a target of your choice, with regular restore tests. See [Backup and restore](/en/doku/backup).
- **Full export** in open formats (CSV, JSON, PDF) – your safety net, independent of BillJack. It contains no secrets.
- **No telemetry.** BillJack never phones home.

## Found a vulnerability?

Please report it privately, not as a public issue. The reporting channel is described in [`SECURITY.md`](__REPO_URL__/blob/main/SECURITY.md) in the repository.

## Related pages

- [API and MCP](/en/funktionen/api-mcp)
- Guide: [Keeping receipts correctly](/en/ratgeber/belege-aufbewahren)
