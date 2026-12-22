---
title: Updating BillJack
description: Install a new BillJack version – back up, pull the code, build images, run migrations, verify and roll back if needed.
---

# Updating

## Before the update

1. Read the **release notes** in the repository – especially anything about migrations.
2. Take a **fresh backup** (`sh infra/scripts/backup-now.sh`) and check that it completed (see [Backup](/en/doku/backup)).

## Installing the update

```sh
cd billjack
git pull
docker compose -f infra/compose.production.yml build
docker compose -f infra/compose.production.yml up -d
```

Migrations run as a separate service **before** the API starts. If a migration fails, the API does not start on a half-migrated database.

## Verifying

```sh
docker compose -f infra/compose.production.yml ps
docker compose -f infra/compose.production.yml logs --tail=50 api
```

Sign in and look at the overview. `sh infra/scripts/backup-status.sh` should show the last backup, check and restore-test runs as `ok`.

## Rolling back

If a new version has run migrations, the safe way back is **restoring the backup** from before the update together with the previous code version. The operations handbook `docs/betrieb.md` describes the steps.

::: tip Security updates
Keep the server’s operating system and Docker up to date too. Automatic security updates for the operating system are a good default.
:::
