---
title: BillJack aktualisieren
description: Neue Version von BillJack einspielen – Backup, Code holen, Images bauen, Migrationen ausführen, prüfen und bei Bedarf zurückrollen.
---

# Update

## Vor dem Update

1. Lies die **Versionshinweise** im Repository – besonders Hinweise zu Migrationen.
2. Mach ein **frisches Backup** (`sh infra/scripts/backup-now.sh`) und prüfe, dass es durchgelaufen ist (siehe [Backup](/doku/backup)).

## Update einspielen

```sh
cd billjack
git pull
docker compose -f infra/compose.production.yml build
docker compose -f infra/compose.production.yml up -d
```

Mit fertigen Images (`BILLJACK_IMAGE_PREFIX` gesetzt, siehe [Installation](/doku/installation#fertige-images-statt-selbst-bauen)) wechselst du stattdessen auf die neue Version:

```sh
cd billjack
git fetch --tags && git checkout v0.2.0          # die neue Version
# in infra/.env: BILLJACK_VERSION=0.2.0
docker compose -f infra/compose.production.yml pull
docker compose -f infra/compose.production.yml up -d --no-build
```

Die Migrationen laufen als eigener Dienst **vor** dem Start der API. Schlägt eine Migration fehl, startet die API nicht mit halbem Stand.

## Prüfen

```sh
docker compose -f infra/compose.production.yml ps
docker compose -f infra/compose.production.yml logs --tail=50 api
```

Melde dich an und sieh dir die Übersicht an. Mit `sh infra/scripts/backup-status.sh` solltest du den letzten Lauf von Backup, Prüfung und Wiederherstellungstest als `ok` sehen.

## Zurückrollen

Hat eine neue Version Migrationen ausgeführt, ist der sichere Weg zurück die **Wiederherstellung des Backups** von vor dem Update zusammen mit dem vorherigen Code-Stand. Die Schritte beschreibt das Betriebshandbuch `docs/betrieb.md`.

::: tip Sicherheitsupdates
Halte auch das Betriebssystem des Servers und Docker aktuell. Automatische Sicherheitsupdates des Betriebssystems sind eine gute Voreinstellung.
:::
