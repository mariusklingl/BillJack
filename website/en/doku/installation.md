---
title: Installation with Docker Compose
description: Install BillJack on your own server – requirements, DNS, environment file, generating secrets and starting with one command. With automatic TLS via Caddy.
---

# Installation

BillJack runs as a set of containers that **Docker Compose** starts with a single command: web server with automatic TLS (Caddy), web app, API, background worker, PostgreSQL and a backup service. Migrations run as a separate one-off step before the API starts.

## Requirements

- A Linux server with **Docker** and **Docker Compose** (the `docker compose` plugin).
- A **domain or subdomain** pointing at the server, for example `billjack.example`.
- Open ports **80** (only for certificate issuance and the redirect) and **443**. Everything else stays inside the internal Docker network.
- Optionally a storage target for backups (SFTP access or any other restic target).

::: tip Server location
Bookkeeping data is subject to retention and access obligations. A server in Germany or the EU is usually the simplest choice – if in doubt, check with your tax adviser what applies to you.
:::

## 1. Get the code

```sh
git clone https://github.com/__REPO__.git billjack
cd billjack
```

## 2. Set up the environment

```sh
cp infra/.env.production.example infra/.env
chmod 600 infra/.env
```

In `infra/.env`, enter at least your domain (`BILLJACK_DOMAIN`) and the mail server for system e-mails (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`) – without it BillJack does not start in production. All variables are explained on the [configuration](/en/doku/konfiguration) page.

## 3. Generate secrets

```sh
sh infra/scripts/generate-secrets.sh
```

The script fills every empty secret with a strong random value – database passwords, session secret, the master key for stored secrets and the backup password – without printing them. It never overwrites existing values. With the example values from the repository, the API refuses to start in production.

::: warning Back up the master key
The master key (`SECRETS_MASTER_KEY_V1`) encrypts mailbox passwords, AI keys and webhook secrets. If it is lost, those secrets can no longer be read. Keep a copy somewhere other than the server. You can rotate it later, see [Configuration](/en/doku/konfiguration#rotating-the-master-key).
:::

## 4. Start

```sh
docker compose -f infra/compose.production.yml build
docker compose -f infra/compose.production.yml up -d
docker compose -f infra/compose.production.yml ps
```

Building the images the first time takes a few minutes. After that Caddy obtains the TLS certificate and BillJack is reachable at your domain. Continue with the [first start](/en/doku/erster-start).

### Published images instead of building

For every version the three images are published in the GitHub Container Registry, for ordinary servers (amd64) and for ARM (arm64). Your server then builds nothing itself. Put this into `infra/.env`:

```sh
BILLJACK_IMAGE_PREFIX=__IMAGE_PREFIX__
BILLJACK_VERSION=0.1.0   # the version you want to run
```

and start without building:

```sh
git checkout v0.1.0      # the state of the repository that belongs to the version
docker compose -f infra/compose.production.yml pull
docker compose -f infra/compose.production.yml up -d --no-build
```

You still need the repository on the server: it holds the compose files, the scripts and the database setup.

## Behind an existing reverse proxy

If you already run a reverse proxy, Caddy runs without its own TLS on `127.0.0.1:8080`: in `infra/.env` you set `BILLJACK_CADDY_MODE=proxy`, name your proxy’s address in `BILLJACK_TRUSTED_PROXIES` and set `TRUST_PROXY_HOPS=2` so per-IP rate limits work correctly. You start with the additional file `infra/compose.behind-proxy.yml`. Details are in the operations handbook `docs/operations.md` (English) or `docs/betrieb.md` (German) in the repository.

## What is reachable from outside

Only the web server. PostgreSQL, file storage and the background worker are only reachable inside the internal network. Apart from sign-in, the only public routes are: accepting an invitation, resetting a password and the health check.

## Next steps

- [First start](/en/doku/erster-start)
- [Set up backups](/en/doku/backup)
- [Updating](/en/doku/update)
