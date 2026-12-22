# Operations handbook

This handbook walks you through setting up, updating, backing up and restoring your own BillJack instance with Docker Compose. Every command can be copied; all commands run in the top-level folder of the repository (`billjack/`). The German version, with the same structure, is [betrieb.md](betrieb.md).

All domains and addresses in this handbook (`billjack.example`) are examples – your own values live only in `infra/.env`, never in the code.

## 1. Overview

`docker compose -f infra/compose.production.yml up -d` starts everything:

| Service    | Purpose                                                                                        |
| ---------- | ---------------------------------------------------------------------------------------------- |
| `caddy`    | web server with automatic TLS; serves the web app and forwards `/api` to the API               |
| `api`      | HTTP API (Hono)                                                                                |
| `worker`   | background service: mail, jobs, events                                                         |
| `migrate`  | one-shot, before API and worker: applies database migrations; if it fails, nothing else starts |
| `postgres` | PostgreSQL 17, reachable on the internal network only                                          |
| `backup`   | encrypted backups (restic) on a schedule, weekly check, monthly restore test                   |
| `restore`  | restore tool, never started by `up`                                                            |

**Networks:** only `caddy` publishes ports (80 and 443). PostgreSQL sits on the internal network `backend` with no route to the outside. `api`, `worker` and `backup` also join `frontend` because they need outbound connections (mail server, backup target, password-breach check).

**Hardening:** every container runs without root rights, with a read-only file system, without Linux capabilities (`cap_drop: ALL`) and with `no-new-privileges`. Image versions are pinned. The application uses two database roles (`billjack_app` without schema rights, `billjack_migrator` for migrations only); the backup uses a third, read-only one (`billjack_backup`). Only the `migrate` service receives the migrator password – `api` and `worker` never see it, in either mode, and `migrate` in turn sees none of the app secrets. Code running inside API or worker therefore cannot sign in as the migrator role, which as owner of the tables could disable triggers and bypass row-level security. CI checks this for every combination of the compose files (`pnpm check:compose`).

**Data (Docker volumes):** `postgres-data` (database), `billjack-files` (receipts and PDFs), `caddy-data` (certificates), `backup-status` (status files of the backup jobs), `backup-work`, `backup-cache` (working data of the backup).

## 2. Requirements

- A Linux server (Debian/Ubuntu or similar) with at least 2 GB RAM and room for the database, the receipts and the restore test (which briefly needs the size of the database dump plus the files once more).
- **Docker Engine** and **Docker Compose** 2.24 or newer (`docker compose version`).
- A **domain or subdomain** whose DNS A/AAAA record points to the server.
- Firewall: **80** (certificate issuance and redirect) and **443** open, SSH by key only. Everything else closed.
- A mail server for system mail (invitations, password reset, security notices); TLS is mandatory.
- Recommended: an encrypted volume (LUKS) for `/var/lib/docker` and automatic operating-system security updates.

```sh
sudo ufw default deny incoming
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw enable
```

> Docker publishes ports around `ufw`. That is harmless here because only `caddy` publishes any ports at all – verify after the start with `docker ps` (only `caddy` shows ports).

## 3. First setup

### 3.1 Get the code

```sh
git clone https://github.com/mariusklingl/BillJack.git billjack
cd billjack
```

### 3.2 Configure the environment

```sh
cp infra/.env.production.example infra/.env
chmod 600 infra/.env
```

Open `infra/.env` and set at least `BILLJACK_DOMAIN`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`. Every variable is explained in the file.

### 3.3 Generate secrets

```sh
sh infra/scripts/generate-secrets.sh
```

The script fills every empty secret with a strong random value (database passwords, session secret, master key, backup password) – **without printing them**. It never overwrites existing values, so running it again is safe.

> **Store `SECRETS_MASTER_KEY_V1` and `RESTIC_PASSWORD` somewhere off the server now** (password manager, printout in a safe). Without the master key, stored mailbox passwords are unreadable; without the backup password, no backup can be read. On the server they live only in `infra/.env`.

**Alternative: Docker secrets.** If you do not want the values as environment variables inside the containers (`docker inspect` shows them to users with Docker access), keep them as files:

```sh
sh infra/scripts/generate-secrets.sh --docker-secrets
export COMPOSE_FILE=infra/compose.production.yml:infra/compose.docker-secrets.yml
```

The files live in `infra/secrets/` (folder readable by you only; the files themselves readable because the containers run as a different, unprivileged user). In this mode the secret variables in `infra/.env` stay empty; put `SMTP_PASSWORD` and further key versions into `infra/secrets/smtp_password` and `…/secrets_master_key_v2`. All commands below stay the same – `COMPOSE_FILE` makes `docker compose` read both files (for brevity this handbook writes `-f infra/compose.production.yml`; once you have set `COMPOSE_FILE`, leave `-f …` out).

### 3.4 Start

```sh
docker compose -f infra/compose.production.yml build
docker compose -f infra/compose.production.yml up -d
docker compose -f infra/compose.production.yml ps
```

**Published images instead of building:** for every version the three images are in the GitHub Container Registry (amd64 and arm64). Set `BILLJACK_IMAGE_PREFIX=ghcr.io/mariusklingl/billjack` and `BILLJACK_VERSION=<version>` in `infra/.env`, check out the matching state (`git checkout v<version>`) and start with `docker compose -f infra/compose.production.yml pull` and `… up -d --no-build` instead of `build`. An update works the same way: check out the new version, raise `BILLJACK_VERSION`, `pull`, `up -d --no-build`.

The first build takes a few minutes. Then Caddy fetches the certificate; `ps` shows all services as `healthy` (`migrate` shows `Exited (0)` – that is correct).

```sh
curl -sS https://billjack.example/api/v1/health
```

Answer: `{"status":"ok"}`. Only Caddy is reachable from outside: `docker ps --format '{{.Names}}\t{{.Ports}}'` shows ports for `caddy` only.

### 3.5 Create the first user

First-start setup is open only while there is **no user** **and** a `SETUP_TOKEN` is set.

```sh
sh infra/scripts/generate-secrets.sh --setup-token
docker compose -f infra/compose.production.yml up -d
```

Create the first account (the password is read silently so it does not end up in your shell history):

```sh
read -rs BJ_PASSWORD
read -rs SETUP_TOKEN
curl -sS https://billjack.example/api/v1/setup \
  -H "Content-Type: application/json" \
  -H "X-Setup-Token: $SETUP_TOKEN" \
  -d "{\"name\":\"Jana Example\",\"email\":\"jana@billjack.example\",\"password\":\"$BJ_PASSWORD\",\"workspaceName\":\"Example Web Design\"}"
unset BJ_PASSWORD SETUP_TOKEN
```

Then sign in in the browser and set up two-factor authentication. Afterwards **empty `SETUP_TOKEN`** in `infra/.env` (or the file `infra/secrets/setup_token`) and restart: `docker compose -f infra/compose.production.yml up -d`.

## 4. Behind an existing reverse proxy

If another proxy (nginx, Traefik, another Caddy) already owns port 443, run BillJack without its own TLS on an internal port.

In `infra/.env`:

```sh
BILLJACK_CADDY_MODE=proxy
BILLJACK_TRUSTED_PROXIES=172.18.0.1/32   # your proxy's address as Caddy sees it (below)
TRUST_PROXY_HOPS=2                       # your proxy + Caddy
PUBLIC_URL=https://billjack.example      # the address users reach BillJack at
```

Start with the additional file:

```sh
docker compose -f infra/compose.production.yml -f infra/compose.behind-proxy.yml up -d
```

Caddy then listens on `127.0.0.1:8080` only (change with `BILLJACK_PROXY_PORT`). Your proxy forwards **everything** under the domain there. It must set `X-Forwarded-For`, keep `Host`, send `X-Forwarded-Proto: https` and allow uploads up to 26 MiB. Example nginx block:

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto https;
    client_max_body_size 26m;
}
```

**Which address does Caddy see?** If your proxy runs on the server itself and connects to `127.0.0.1:8080`, the connection reaches Caddy neither from `127.0.0.1` nor from `docker0` (`172.17.0.1`), but from the gateway address of the compose network `billjack_frontend` – Docker forwards the port through `docker-proxy`. After the first start, this shows it:

```sh
docker network inspect billjack_frontend --format '{{range .IPAM.Config}}{{.Gateway}}{{end}}'
```

Enter it with `/32` (`172.18.0.1` above is only an example; if Docker recreates the network, it may change). If your proxy itself runs as a container, enter its address instead. The default `private_ranges` covers both cases and is safe as well, because port 8080 is published on `127.0.0.1` only.

> **Important for per-IP rate limiting:** if `BILLJACK_TRUSTED_PROXIES` and `TRUST_PROXY_HOPS` are wrong, the application sees all users as one address (or trusts one invented by the client). Check it after setup in the API's access log.

The scripts (`restore.sh` etc.) must know both files: `export BILLJACK_COMPOSE="docker compose -f infra/compose.production.yml -f infra/compose.behind-proxy.yml"`.

## 5. Set up backups

What is backed up: the database (`pg_dump`, custom format, taken from one consistent database snapshot together with the row count of every table) and the receipts folder (together with a list of all SHA-256 checksums). **restic** encrypts and deduplicates before anything leaves the server; the target sees encrypted data only.

Schedule (container clock = UTC): **daily** after `BACKUP_HOUR_UTC` (default 2 am), **weekly** `restic check` (Sunday), **monthly** restore test (on the 1st). If a run fails, the scheduler retries hourly.

**Retention** (default, adjustable with `BACKUP_KEEP_DAILY/WEEKLY/MONTHLY/YEARLY`): 7 daily, 4 weekly, 12 monthly and 10 yearly snapshots. The daily and weekly ones catch mistakes of the last month, the monthly ones those of the last year. The yearly ones cover the statutory retention periods (up to ten years), so even a mistake noticed years later – at a tax audit, say – can be undone. Stored files are immutable and restic deduplicates, so the extra snapshots cost little space. The statutory retention (GoBD) is met by the running instance with its immutable data – it does not replace a backup, because it does not help when the server fails or the data is destroyed.

After each run the service removes snapshots outside these rules (`BACKUP_PRUNE=true`, the default), so a simple web-hosting target does not fill up. For that it needs the right to delete at the target – what this means if the server is taken over, and how to avoid it, is in §5.5.

Target and access are set in `infra/.env` (`RESTIC_REPOSITORY`) and in the folder `infra/backup-credentials/`:

```sh
mkdir -m 700 infra/backup-credentials
```

### 5.1 SFTP (recommended for web-hosting storage)

```sh
# Create a key (no passphrase, used only for the backup)
ssh-keygen -t ed25519 -N '' -C billjack-backup -f infra/backup-credentials/id_ed25519
# Install the public key at your host (authorized_keys), then pin the host key:
ssh-keyscan -t ed25519 storage.billjack.example > infra/backup-credentials/known_hosts
ssh-keygen -lf infra/backup-credentials/known_hosts    # compare the fingerprint with your host's!
```

In `infra/.env`: `RESTIC_REPOSITORY=sftp:backup@storage.billjack.example:/billjack`

The containers run as user 10001, which must be able to read the files:

```sh
sudo chown 10001:10001 infra/backup-credentials/id_ed25519 infra/backup-credentials/known_hosts
sudo chmod 600 infra/backup-credentials/id_ed25519
```

The host key is checked **strictly** (no trust on first use): if the target's key changes, the backup aborts instead of sending data to a stranger.

### 5.2 FTPS through rclone

If your host offers only FTP(S), use restic through rclone. Plain, unencrypted FTP is refused by the backup (the login password would cross the network in clear text).

```sh
docker compose -f infra/compose.production.yml run --rm --no-deps -it backup rclone obscure -
```

Type your FTP password; put the output (the obscured value) into `infra/backup-credentials/rclone.conf`:

```ini
[billjack-ftps]
type = ftp
host = ftp.billjack.example
user = backup
pass = <obscured value>
explicit_tls = true
```

In `infra/.env`: `RESTIC_REPOSITORY=rclone:billjack-ftps:billjack-backup` (make the file readable with `sudo chown 10001:10001 …`). Without `explicit_tls = true` (or `tls = true` for implicit FTPS) the backup aborts with an explanation.

The backup checks **every** entry in `rclone.conf` (including one wrapped by another, such as `crypt`) and refuses: `http://` addresses (`url`, `endpoint`, …), a switched-off certificate check (`no_check_certificate`) or weak SSH ciphers (`insecure_cipher`), and SFTP through rclone without a pinned host key – add `known_hosts_file = /run/backup-credentials/known_hosts` to the entry (§5.1). Variables of the `backup` service that would bypass these checks (`RCLONE_CONFIG_<NAME>_…`, `…NO_CHECK_CERTIFICATE`, `…INSECURE…`) are refused as well. Schemes are compared regardless of case (`REST:HTTP://` is as unacceptable as `rest:http://`).

### 5.3 Local folder or another target

For a second disk or a mounted network drive: `RESTIC_REPOSITORY=/backup-target` and `BILLJACK_BACKUP_LOCAL_DIR=/path/on/the/host` (the folder must be writable for user 10001: `sudo chown 10001:10001 /path/on/the/host`). Other restic targets (`s3:https://…`, `b2:…`, `rest:https://…`) work as well as long as they use TLS; add their credentials as environment variables of the `backup` service (in a compose file of your own, not in the repository). For a second target independent of your host, run a second instance of the `backup` service with a different `RESTIC_REPOSITORY`.

### 5.4 Verify

```sh
docker compose -f infra/compose.production.yml up -d
sh infra/scripts/backup-now.sh        # one run right now
sh infra/scripts/backup-status.sh     # status of all jobs
```

After a start, the first backup runs automatically (once `BACKUP_HOUR_UTC` of the day has passed). `backup-status.sh` prints one status file per job (`backup`, `check`, `restore-test`):

```json
{
  "job": "backup",
  "state": "ok",
  "lastSuccessAt": "2027-01-15T02:00:07Z",
  "snapshot": "9baa326b",
  "tables": "53",
  "files": "412"
}
```

`state` is `ok`, `failed`, `running` or `disabled` (no target configured). On `failed`, `reason` carries a fixed code (table in §10). Neither status files nor log lines (`docker compose … logs backup`) contain passwords or file names.

**Do this once:** run `sh infra/scripts/restore-test.sh` (§7.2) and keep the backup password separate from the server.

### 5.5 Protecting backups against deletion

**What a compromised server can do.** Whoever gains root or Docker access on the server (or runs code inside the backup container) has everything the backup has: the SSH key or rclone credentials for the target and the restic password. With the default setting this access may also **delete** at the target – pruning old snapshots runs in the same container. A ransomware attack typically deletes the backups first and then encrypts the server. Against disk failure, operator mistakes (`down -v`) or the loss of your host the default is enough; against a compromised server it is not. (With the restic password an attacker can read the backups anyway – no setting helps against that, only a secure server.)

**Hardened setup:**

1. **A target that only allows appending.** For example a [restic REST server](https://github.com/restic/rest-server) with `--append-only` on another machine (`RESTIC_REPOSITORY=rest:https://backup.billjack.example/billjack`), or S3-compatible storage with object lock (compliance mode, a period at least as long as the retention of the daily snapshots) and an access key without the right to delete. Some hosters also offer snapshots of the storage that the server's credentials cannot delete.
2. **`BACKUP_PRUNE=false`** in `infra/.env`. The container then never deletes anything at the target, and no run fails for lack of the right to delete.
3. **Prune from a second, trusted machine** with credentials of its own that may delete and never reach the server – for example monthly, with the same rules as above:

   ```sh
   restic -r rest:https://backup.billjack.example/billjack forget --prune \
     --host billjack --tag billjack \
     --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --keep-yearly 10
   ```

   With the REST server this is a second instance without `--append-only` that only this machine can reach (or the command runs on the storage machine itself).

4. **A second, independent copy**: another provider, other credentials – for example a second instance of the `backup` service (§5.3) or `restic copy` from the trusted machine, plus an offline copy now and then (an external disk in a drawer).

Even an append-only target does not stop an attacker from appending new, useless snapshots. The old ones survive, though – so watch for warnings of the backup and the restore test (§5.4), and prune on the trusted machine only once you know the latest snapshots are sound.

## 6. Update

Before every update: a fresh backup.

```sh
cd billjack
sh infra/scripts/backup-now.sh
git pull
docker compose -f infra/compose.production.yml build
docker compose -f infra/compose.production.yml up -d
docker compose -f infra/compose.production.yml ps
docker compose -f infra/compose.production.yml logs --tail=50 migrate api
```

`migrate` runs before API and worker; if a migration fails, the old API version stays up (Drizzle applies pending migrations in one transaction, so the database is not left half-changed). Read the release notes before updating.

**Rolling back:** migrations only go forward. The safe way back is to check out the previous code (`git checkout <previous-version>`), rebuild, and restore the backup from before the update (§7.1, with `--force`). To keep several versions side by side, set `BILLJACK_VERSION=<name>` in `infra/.env` – the images are then called `billjack-app:<name>`.

Images and the operating system age: repeat the update (`build`) regularly so new base images with security fixes flow in, and keep Docker and the operating system up to date.

## 7. Restore

### 7.1 Into an empty environment (new server, total loss)

Prerequisite: the same `RESTIC_PASSWORD` and the master key versions (`SECRETS_MASTER_KEY_V…`) that were set when the backup was made (from your copy off the server) and access to the backup target.

```sh
git clone https://github.com/mariusklingl/BillJack.git billjack && cd billjack
# create infra/.env (domain, target, keys – the OLD values), set up infra/backup-credentials/ if needed
docker compose -f infra/compose.production.yml build
docker compose -f infra/compose.production.yml up -d postgres      # database only, no migration yet
sh infra/scripts/restore.sh
docker compose -f infra/compose.production.yml up -d
```

`restore.sh` fetches the newest snapshot (or `--snapshot <ID>`), **checks the file checksums and the dump's readability before changing anything**, loads the database in one transaction, adds the files, and then compares the row count of every table and every file hash with the backup. It exits with an error on any difference.

**Safeguard:** if the database already contains tables or the files folder already contains files, the script refuses (exit code 3). With `--force` you replace the content on purpose: web server, API and worker are stopped, all schemas of the database are replaced in **one** transaction (on failure the old state stays), and files are only added, never overwritten.

```sh
sh infra/scripts/restore.sh --force --snapshot 2429ebdf
```

### 7.2 Restore test

```sh
sh infra/scripts/restore-test.sh
```

The test restores the latest backup into a throw-away environment (its own PostgreSQL process inside the backup container, reachable only through a socket) and compares row counts and file hashes. Your running system is untouched. It also runs monthly on its own; the result is in `restore-test.json` (`sh infra/scripts/backup-status.sh`). Files that appeared after the backup started count as `filesAddedLater` – stored files are immutable, so they can only be missing, never different.

## 8. Changing keys and passwords

### Changing the master key

**Master key (`SECRETS_MASTER_KEY_V…`).** It encrypts the stored secrets: mailbox passwords (SMTP, IMAP), the AI key and the signing secrets of webhooks. Every secret carries the number of the key version it was sealed with. The highest version that is set seals; every version that is set opens. Change the key when it may have become known – or as a precaution.

1. Generate a new key: `openssl rand -base64 32`
2. Add it as the **next** version – in `infra/.env` as `SECRETS_MASTER_KEY_V2` (or in `infra/secrets/secrets_master_key_v2`). Keep the old version for now.
3. Restart: `docker compose -f infra/compose.production.yml up -d` (API and worker). New secrets are sealed with version 2 from now on; old ones stay readable.
4. See what there is to do (changes nothing):

   ```sh
   docker compose -f infra/compose.production.yml run --rm --no-deps api node src/reseal.ts --check
   ```

   The output lists per kind (e.g. `delivery.smtp_password`), over all workspaces: checked / outdated / unreadable – numbers only, never a secret.

5. Re-seal:

   ```sh
   docker compose -f infra/compose.production.yml run --rm --no-deps api node src/reseal.ts
   ```

   Every secret is opened with its version and sealed anew with the newest one, each in a transaction of its own. A second run changes nothing; you can repeat it at any time. The log has one line with the numbers per workspace.

6. Only when `--check` reports **"0 nicht lesbar"** (unreadable) and **"0 veraltet"** (outdated) (exit code 0) **and a new backup has run since** (`sh infra/scripts/backup-now.sh`), remove the old version: empty the variable in `infra/.env` (or empty the file `infra/secrets/secrets_master_key_v1` – do not delete it, Compose expects it). Then `up -d`.
7. **Keep the old key offline** as long as older backups exist: in them the secrets are still sealed with the old version. Restoring such a backup needs the old key (then run `reseal` again).

Locally (development): `pnpm --filter @billjack/api reseal --check` or `pnpm --filter @billjack/api reseal`.

**"Unreadable"** means: the version the secret was sealed with is not set, or the stored value is damaged. The command then ends with exit code 1 and leaves the record unchanged; all others are still processed. Remedy: set the missing old version again and run `reseal` – or enter the secret again in the settings (e.g. Settings → E-Mail → save password). The app itself answers an unreadable secret with "unreadable" only (as an error hint in the settings of the mailbox and of the AI key) and does not crash.

**Not affected:**

- The **two-factor secrets and recovery codes** are kept by the sign-in (better-auth) itself: TOTP secrets are encrypted with a key derived from `AUTH_SECRET`, recovery codes are stored as a list encrypted with `AUTH_SECRET`. They depend on `AUTH_SECRET`, not on the master key – `reseal` does not touch them, and changing `AUTH_SECRET` makes them unusable (see below).
- **API tokens** are stored as hashes only; there is nothing to decrypt.
- **System mails in the queue** (invitations, password links) are briefly sealed with the master key. Do not remove the old version in the same minute somebody sent an invitation; a system mail that can no longer be opened fails (in the worker log) and has to be triggered again.
- **Deleted webhooks** are not re-sealed (the database no longer lets their row change); they sign nothing any more, their old secret is worthless.

More than three versions: pass further variables `SECRETS_MASTER_KEY_V4…` to `api` and `worker` with a compose file of your own – not to `migrate`, which needs no keys (the container entrypoint reads up to version 9). A new version must always be higher than any version used before.

### Other secrets

**Do not change `AUTH_SECRET`.** It protects the two-factor secrets and recovery codes; a new value makes every two-factor setup unusable and ends all sessions.

**Change a database role's password:**

```sh
docker compose -f infra/compose.production.yml exec postgres psql -U postgres -d billjack
# in psql:  \password billjack_app     (likewise billjack_migrator, billjack_backup)
```

Then put the new value into `infra/.env` (or the secret file) and run `up -d`. The scripts that create the roles run only at the very first start of the database.

**Adding the backup role later** (database created before the backup service existed): once

```sh
docker compose -f infra/compose.production.yml exec postgres psql -U postgres -d billjack -c \
  "CREATE ROLE billjack_backup LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS; GRANT pg_read_all_data TO billjack_backup; GRANT CONNECT ON DATABASE billjack TO billjack_backup;"
docker compose -f infra/compose.production.yml exec postgres psql -U postgres -d billjack
# in psql:  \password billjack_backup     – the same password as DB_BACKUP_PASSWORD
```

## 9. Day-to-day operation

```sh
docker compose -f infra/compose.production.yml ps                       # state
docker compose -f infra/compose.production.yml logs --tail=100 -f api   # log (api, worker, caddy, backup, postgres)
docker compose -f infra/compose.production.yml restart api worker       # restart
docker compose -f infra/compose.production.yml down                     # stop (data stays)
```

`down -v` deletes the volumes – that is, **all data**. Never without a fresh, verified backup.

Container logs are capped at 5 × 10 MB. Certificates live in the volume `caddy-data`; Caddy renews them on its own.

## 10. Troubleshooting

| Observation                                   | Cause and remedy                                                                                                                                                                        |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose` says `Set BILLJACK_DOMAIN …` | A required setting is missing in `infra/.env` (`BILLJACK_DOMAIN`, `SMTP_HOST`, `SMTP_FROM`).                                                                                            |
| No certificate, browser shows an error        | `docker compose … logs caddy`: DNS does not point to the server, port 80/443 blocked, or the certificate authority's issuance limit is reached. `BILLJACK_ACME_EMAIL` gets you notices. |
| `api` does not start, log names variables     | Invalid setting (only names, never values, are logged). Typical: example values left in – in production the API refuses `dev-only` values and `http://` addresses.                      |
| `migrate` shows `Exited (1)`                  | `docker compose … logs migrate`. The API deliberately does not start. Restore the backup or fix the cause, then `up -d`.                                                                |
| `worker` does not start                       | `SMTP_HOST` is missing or incomplete (system mail is required in production).                                                                                                           |
| All users share one request limit             | `TRUST_PROXY_HOPS` / `BILLJACK_TRUSTED_PROXIES` wrong (§4).                                                                                                                             |
| Backup status `failed` – `reason` …           | see below                                                                                                                                                                               |

**Backup error codes (`reason`):**

| Code                                                                                          | Meaning and remedy                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `repository-not-configured`                                                                   | `RESTIC_REPOSITORY` is missing.                                                                                                                                                                                         |
| `restic-password-missing`                                                                     | `RESTIC_PASSWORD` is missing.                                                                                                                                                                                           |
| `repository-config-invalid`                                                                   | Target not allowed (plain FTP, `http://`, certificate check switched off), SFTP key or `known_hosts` missing, rclone entry missing, without TLS or (SFTP) without `known_hosts_file` (§5.2). The message is in the log. |
| `repository-unreachable`                                                                      | Target unreachable, wrong password, changed host key. Read the log: `docker compose … logs backup`.                                                                                                                     |
| `repository-missing` / `repository-init-failed`                                               | Repository missing (during restore) or could not be created (permissions at the target).                                                                                                                                |
| `database-password-missing` / `database-unreachable` / `database-snapshot-failed`             | Check the access of the role `billjack_backup` (§8, adding it later).                                                                                                                                                   |
| `database-count-failed` / `database-empty` / `database-dump-failed` / `files-manifest-failed` | Database or files volume not readable; read the log.                                                                                                                                                                    |
| `restic-backup-failed` / `retention-failed` / `repository-check-failed`                       | Transfer, cleanup or check at the target failed (space, locks: `restic unlock`; append-only target: `BACKUP_PRUNE=false`, §5.5).                                                                                        |
| `no-snapshot` / `restic-restore-failed` / `dump-missing` / `dump-unreadable`                  | No snapshot, or a damaged one, in the repository.                                                                                                                                                                       |
| `scratch-database-failed` / `scratch-roles-failed`                                            | Restore test: not enough space or memory for the throw-away database.                                                                                                                                                   |
| `database-restore-failed`, `row-counts-differ`, `file-hashes-differ`                          | The snapshot cannot be restored losslessly or differs from the backup – **take it seriously**, test older snapshots with `--snapshot`.                                                                                  |
| `target-not-empty`                                                                            | Restore into a non-empty environment without `--force`.                                                                                                                                                                 |
| `prune-setting-invalid`                                                                       | `BACKUP_PRUNE` is neither `true` nor `false`.                                                                                                                                                                           |

## 11. Known limits

- **Recovery point:** the database is backed up daily (`pg_dump`); a WAL archive for point-in-time recovery (PITR) is not set up yet. Run `sh infra/scripts/backup-now.sh` before risky steps.
- **Per-IP limiting at Caddy** (coarse) does not exist because it would need an extra Caddy module; the application rate-limits finely per account and IP.
- **IPv6:** if the server has an AAAA record but the Docker network `frontend` has no IPv6, Docker accepts IPv6 connections through `docker-proxy`, and Caddy sees the same gateway address for **all** IPv6 clients – they then share one rate limit, so an attacker over IPv6 can slow down sign-in for every IPv6 user. Remedy: enable IPv6 for the network `frontend` (`enable_ipv6: true` with a subnet of its own, in a compose file of your own) or leave out the AAAA record.
- The `worker` service has no real health endpoint yet; its health check only proves that the process is running.
- Status files live in the volume `backup-status`; the API sees them read-only at `/var/lib/billjack/backup-status` (variable `BACKUP_STATUS_DIR`). Settings › Backup status does not read them yet – that follows with the export module.
- Base images (Node, Caddy, PostgreSQL, Alpine) are pinned to exact versions, not to digests; update them deliberately.
