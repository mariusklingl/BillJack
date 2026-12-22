---
title: Backup and restore
description: Encrypted BillJack backups with restic – to SFTP, FTPS or any other target – restoring into an empty environment and an automatic restore test.
---

# Backup and restore

You have to keep invoices and receipts for years. A backup that has never been restored is just a hope – which is why the restore test ships with BillJack.

## What is backed up

- The **database** as a `pg_dump` in custom format.
- The **file directory** with all receipts and PDFs.

Backups use **restic**: encrypted before the data leaves the server, and deduplicated. The target only ever sees encrypted data.

## Choosing a target

You set the target with `RESTIC_REPOSITORY`. Suitable for web hosting storage:

- **SFTP** (preferred), for example `sftp:backup@host.example:/billjack`,
- **FTPS** via restic’s rclone backend,
- any other target restic supports.

The backup script refuses unencrypted FTP, because the access password would travel in plain text. It likewise refuses rclone targets that have certificate checking switched off (also via environment variables), that are addressed via `http://`, or whose SFTP target has no stored host key (`known_hosts`).

::: danger Keep the backup password separate
Without `RESTIC_PASSWORD`, no backup can be decrypted. Keep it – together with the master key (`SECRETS_MASTER_KEY_V1` and every older version as long as old backups exist) – away from the server, for example offline in a password manager.
:::

## Schedule

- A backup **every day** (after `BACKUP_HOUR_UTC`, default 2:00 UTC).
- Retention: 7 daily, 4 weekly, 12 monthly and 10 yearly snapshots (configurable with `BACKUP_KEEP_DAILY`, `…_WEEKLY`, `…_MONTHLY`, `…_YEARLY`). The service then removes older snapshots (`BACKUP_PRUNE=true`); for an append-only target set `BACKUP_PRUNE=false`.
- `restic check` **every week** to verify the data at the target.
- Every run writes its status to a file and a log line without secrets. Read the status with `sh infra/scripts/backup-status.sh`; `sh infra/scripts/backup-now.sh` starts an extra backup.

## Restoring

```sh
sh infra/scripts/restore.sh
```

The script restores into an **empty** environment and refuses to touch a non-empty database – unless you explicitly confirm with `--force`.

## Practising restores

```sh
sh infra/scripts/restore-test.sh
```

The test restores the latest backup into a throwaway environment and compares row counts and file hashes. It runs monthly on a schedule; the result is in the status file `restore-test.json`, which `sh infra/scripts/backup-status.sh` prints. There is no page for it in the web app.

## Independent of BillJack: the full export

On top of backups you can pull a **full export** at any time (**Einstellungen › Export**, owners only): a ZIP with one CSV and one JSON file per area, all receipts and invoice PDFs and a file with checksums. Credentials, keys and passwords are never included. It is your safety net in case you ever stop using BillJack.

The operations handbook `docs/betrieb.md` in the repository covers everything in detail – including key rotation and troubleshooting.
