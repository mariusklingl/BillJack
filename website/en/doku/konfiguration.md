---
title: Configuration and environment variables
description: All BillJack environment variables – domain, database, keys, sessions, system mail, backup – and which settings deliberately live in the web app.
---

# Configuration

BillJack is configured through **environment variables** in `infra/.env`. Instance-specific values – domain, sender, backup target – live only there, never in the code.

Settings that belong to a **workspace** – company profile, mailbox, AI key, number ranges – are made in the web app, not here.

## Instance

| Variable                                    | Meaning                                                                                                                                 |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `BILLJACK_DOMAIN`                           | Domain of the instance, for example `billjack.example`. Caddy obtains the certificate for it.                                           |
| `PUBLIC_URL`                                | Public address, for example `https://billjack.example`; used for links in e-mails and must be `https`. Empty = derived from the domain. |
| `BILLJACK_ACME_EMAIL`                       | Optional contact address for the certificate authority (expiry notices).                                                                |
| `BILLJACK_HTTP_PORT`, `BILLJACK_HTTPS_PORT` | Published ports (default 80 and 443).                                                                                                   |
| `BILLJACK_CADDY_MODE`                       | `tls` (default: Caddy terminates TLS) or `proxy` (plain HTTP behind your own reverse proxy, see [Installation](/en/doku/installation)). |
| `BILLJACK_TRUSTED_PROXIES`                  | Proxy mode only: address(es) of your proxy, separated by spaces.                                                                        |
| `TRUST_PROXY_HOPS`                          | Number of reverse proxies in front of the API that append `X-Forwarded-For` (default `1` = Caddy only, `2` behind your own proxy).      |
| `BILLJACK_VERSION`                          | Tag of your own image build; only needed if you keep several versions side by side.                                                     |
| `LOG_LEVEL`                                 | `debug`, `info`, `warn` or `error`.                                                                                                     |

The Compose setup sets `NODE_ENV=production`. If the variable is missing in a custom environment, production applies as well – cookies are `Secure` and the private-address switches (see below) have no effect.

## Database

BillJack uses three database roles: one for the application without schema rights, one for migrations and a read-only one for the backup. The container builds the connection addresses from the passwords itself – you only enter these (`sh infra/scripts/generate-secrets.sh` fills them):

| Variable               | Meaning                                                                           |
| ---------------------- | --------------------------------------------------------------------------------- |
| `DB_POSTGRES_PASSWORD` | Password of the database administrator (only to create the roles at first start). |
| `DB_APP_PASSWORD`      | Password of the application role (API, background worker).                        |
| `DB_MIGRATOR_PASSWORD` | Password of the migration role – only the migration step sees it.                 |
| `DB_BACKUP_PASSWORD`   | Password of the read-only backup role.                                            |

`DATABASE_URL` and `DATABASE_MIGRATOR_URL` exist only in the development environment (`.env.example`); with Docker the container sets them.

## Keys and sessions

| Variable                | Meaning                                                                                                                                                                                                                                         |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SECRETS_MASTER_KEY_V1` | Master key for stored secrets: 32 random bytes, Base64. To rotate it, add `SECRETS_MASTER_KEY_V2` (up to `…_V3` in the Compose package) – the highest version set encrypts, every version set can decrypt. See “Rotating the master key” below. |
| `AUTH_SECRET`           | Signs session cookies and protects two-factor secrets; at least 32 random characters.                                                                                                                                                           |
| `SETUP_TOKEN`           | Opens initial setup as long as there is no user yet (at least 24 characters). Remove it afterwards. Empty = setup locked.                                                                                                                       |
| `SESSION_IDLE_MINUTES`  | Sign-out after this much inactivity (default 720).                                                                                                                                                                                              |
| `SESSION_MAX_AGE_DAYS`  | Maximum session lifetime from sign-in (default 14).                                                                                                                                                                                             |
| `PASSWORD_BREACH_CHECK` | `on` checks new passwords against known data breaches; only the first 5 characters of a SHA-1 hash leave the server. `off` for instances without internet access.                                                                               |

Generate keys with `sh infra/scripts/generate-secrets.sh` (with `--setup-token` the setup token as well) or one by one with `openssl rand -base64 32`. With the example values from the repository, the API refuses to start in production. If you would rather not have the values as environment variables in the container, use Docker secrets (`--docker-secrets`, see the operations handbook).

### Rotating the master key

Rotate the master key if it may have become known – or as a precaution:

1. Generate a new key (`openssl rand -base64 32`) and add it as the next version, for example `SECRETS_MASTER_KEY_V2`. The old version stays for now. Restart: new secrets are now sealed with version 2, old ones remain readable.
2. `reseal --check` shows, per kind of secret, how many are checked, outdated or unreadable – numbers only, never a secret. `reseal` re-seals everything with the newest version, each secret in its own transaction; the run can be repeated at will:

   ```sh
   docker compose -f infra/compose.production.yml run --rm --no-deps api node src/reseal.ts --check
   docker compose -f infra/compose.production.yml run --rm --no-deps api node src/reseal.ts
   ```

3. Only when `--check` reports “0 unreadable” and “0 outdated” (exit code 0) **and a new backup has run since**, remove the old version from the configuration. Keep the old key offline as long as older backups exist – restoring one needs it.

Two-factor secrets depend on `AUTH_SECRET`, not on the master key; `reseal` does not touch them. The full guide is in the operations handbook `docs/betrieb.md`, section 8.

## System mail

BillJack needs a mail server for invitations, password resets and security notices. TLS is mandatory.

| Variable                     | Meaning                                                                                               |
| ---------------------------- | ----------------------------------------------------------------------------------------------------- |
| `SMTP_HOST`, `SMTP_PORT`     | Mail server for system e-mails (required in production; port 587 by default).                         |
| `SMTP_USER`, `SMTP_PASSWORD` | Credentials for the mail server.                                                                      |
| `SMTP_FROM`                  | Sender, for example `BillJack <no-reply@billjack.example>`.                                           |
| `MAIL_EXTRA_PORTS`           | Further ports for workspace mailboxes besides 465, 587 and 993, comma-separated (for example `2525`). |

Invoices, on the other hand, go out from **your own mailbox**, which you set up in the workspace settings.

## Files

Receipts and PDFs live in the Docker volume `billjack-files`. The Compose setup sets the path (`FILE_STORAGE_DIR`); you only set it in the development environment.

## Backup

| Variable                                                 | Meaning                                                                                                                                          |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `RESTIC_REPOSITORY`                                      | Backup target, for example `sftp:backup@host.example:/billjack`. Empty = no backup.                                                              |
| `RESTIC_PASSWORD`                                        | Password restic uses to encrypt the backups. Keep it somewhere other than the server.                                                            |
| `BILLJACK_BACKUP_CREDENTIALS_DIR`                        | Folder with the credentials for the target (SFTP key, `known_hosts`, `rclone.conf` for FTPS).                                                    |
| `BILLJACK_BACKUP_LOCAL_DIR`                              | Host folder for a local target (`RESTIC_REPOSITORY=/backup-target`).                                                                             |
| `BACKUP_HOUR_UTC`                                        | Hour (UTC) of the daily backup (default 2).                                                                                                      |
| `BACKUP_CHECK_WEEKDAY`, `BACKUP_RESTORE_TEST_DAY`        | Weekday of the weekly check (1 = Monday … 7 = Sunday) and day of the month of the restore test.                                                  |
| `BACKUP_KEEP_DAILY`, `…_WEEKLY`, `…_MONTHLY`, `…_YEARLY` | Retention: default 7 daily, 4 weekly, 12 monthly and 10 yearly snapshots.                                                                        |
| `BACKUP_PRUNE`                                           | `true` (default): the service removes snapshots outside these rules. `false`: it never deletes anything at the target (for append-only targets). |

Details in [Backup and restore](/en/doku/backup).

## AI

You do **not** enter your AI provider’s key here, but in the workspace settings – stored encrypted, separately per workspace. See [Set up AI](/en/doku/ki-einrichten).

## Development only

These switches appear only in `.env.example`; the Compose setup for operation does not pass them on to the application, and they would have no effect in production. Without them, targets on a private network are blocked.

| Variable                      | Meaning                                                                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------- |
| `AI_ALLOW_PRIVATE_HOSTS`      | Allows a base URL on a private network for the AI (for example a locally hosted model).  |
| `WEBHOOK_ALLOW_PRIVATE_HOSTS` | Allows webhook receivers on a private network and, only there, without https.            |
| `MAIL_ALLOW_PRIVATE_HOSTS`    | Allows mailboxes on private addresses and without encryption (for a local mail catcher). |

::: info Complete list
The authoritative, commented list is `infra/.env.production.example` in the repository. If this page differs from it, the file wins.
:::
