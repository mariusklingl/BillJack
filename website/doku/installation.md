---
title: Installation mit Docker Compose
description: BillJack auf einem eigenen Server installieren – Voraussetzungen, DNS, Umgebungsdatei, Schlüssel erzeugen und mit einem Befehl starten. Mit automatischem TLS über Caddy.
---

# Installation

BillJack läuft als Satz von Containern, die **Docker Compose** mit einem Befehl startet: Webserver mit automatischem TLS (Caddy), Weboberfläche, API, Hintergrunddienst, PostgreSQL und Backup-Dienst. Migrationen laufen als eigener einmaliger Schritt vor der API.

## Voraussetzungen

- Ein Linux-Server mit **Docker** und **Docker Compose** (Plugin `docker compose`).
- Eine **Domain oder Subdomain**, die auf den Server zeigt, zum Beispiel `billjack.example`.
- Offene Ports **80** (nur für die Zertifikatsausstellung und die Weiterleitung) und **443**. Alles andere bleibt im internen Docker-Netz.
- Optional ein Speicherziel für Backups (SFTP-Zugang oder ein anderes restic-Ziel).

::: tip Serverstandort
Buchhaltungsdaten unterliegen Aufbewahrungs- und Zugriffspflichten. Ein Server in Deutschland oder der EU ist meist die einfachste Wahl – kläre im Zweifel mit deiner Steuerberatung, was für dich gilt.
:::

## 1. Code holen

```sh
git clone https://github.com/__REPO__.git billjack
cd billjack
```

## 2. Umgebung einrichten

```sh
cp infra/.env.production.example infra/.env
chmod 600 infra/.env
```

Trage in `infra/.env` mindestens deine Domain (`BILLJACK_DOMAIN`) und den Mailserver für Systemmails ein (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`) – ohne ihn startet BillJack in Produktion nicht. Alle Variablen erklärt die Seite [Konfiguration](/doku/konfiguration).

## 3. Schlüssel erzeugen

```sh
sh infra/scripts/generate-secrets.sh
```

Das Skript füllt alle leeren Geheimnisse mit starken Zufallswerten – Datenbank-Passwörter, Sitzungsgeheimnis, Hauptschlüssel für gespeicherte Geheimnisse und Backup-Passwort – ohne sie auszugeben. Vorhandene Werte überschreibt es nie. Mit den Beispielwerten aus dem Repository startet die API in Produktion nicht.

::: warning Hauptschlüssel sichern
Mit dem Hauptschlüssel (`SECRETS_MASTER_KEY_V1`) werden Postfach-Passwörter, KI-Schlüssel und Webhook-Geheimnisse verschlüsselt. Geht er verloren, sind diese Geheimnisse nicht mehr lesbar. Bewahre eine Kopie getrennt vom Server auf. Wechseln lässt er sich später, siehe [Konfiguration](/doku/konfiguration#hauptschlussel-wechseln).
:::

## 4. Starten

```sh
docker compose -f infra/compose.production.yml build
docker compose -f infra/compose.production.yml up -d
docker compose -f infra/compose.production.yml ps
```

Der erste Bau der Images dauert einige Minuten. Danach holt Caddy das TLS-Zertifikat, und BillJack ist unter deiner Domain erreichbar. Weiter geht es mit dem [ersten Start](/doku/erster-start).

### Fertige Images statt selbst bauen

Für jede Version liegen die drei Images fertig gebaut in der GitHub Container Registry, für gewöhnliche Server (amd64) und für ARM (arm64). Dann baut dein Server nichts selbst. Trage dazu in `infra/.env` ein:

```sh
BILLJACK_IMAGE_PREFIX=__IMAGE_PREFIX__
BILLJACK_VERSION=0.1.0   # die Version, die du betreiben willst
```

und starte ohne Bau:

```sh
git checkout v0.1.0      # der Stand des Repositorys, der zur Version passt
docker compose -f infra/compose.production.yml pull
docker compose -f infra/compose.production.yml up -d --no-build
```

Das Repository brauchst du weiterhin auf dem Server: Es enthält die Compose-Dateien, die Skripte und die Einrichtung der Datenbank.

## Hinter einem vorhandenen Reverse-Proxy

Betreibst du bereits einen Reverse-Proxy, läuft Caddy ohne eigenes TLS auf `127.0.0.1:8080`: In `infra/.env` stellst du `BILLJACK_CADDY_MODE=proxy` ein, nennst mit `BILLJACK_TRUSTED_PROXIES` die Adresse deines Proxys und setzt `TRUST_PROXY_HOPS=2`, damit Begrenzungen je IP-Adresse richtig greifen. Gestartet wird mit der zusätzlichen Datei `infra/compose.behind-proxy.yml`. Die Details stehen im Betriebshandbuch `docs/betrieb.md` im Repository.

## Was von außen erreichbar ist

Nur der Webserver. PostgreSQL, Dateiablage und Hintergrunddienst sind ausschließlich im internen Netz erreichbar. Öffentlich sind außer der Anmeldung nur: Einladung annehmen, Passwort zurücksetzen und der Healthcheck.

## Nächste Schritte

- [Erster Start](/doku/erster-start)
- [Backup einrichten](/doku/backup)
- [Update](/doku/update)
