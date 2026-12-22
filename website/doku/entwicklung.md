---
title: Entwicklung und Mitmachen
description: Wie BillJack aufgebaut ist – modularer Monolith in TypeScript, Hono, React, PostgreSQL und Drizzle im pnpm-Monorepo – und wie du lokal entwickelst und beiträgst.
---

# Entwicklung

BillJack ist ein **modularer Monolith** in TypeScript: ein Deployment, eine Datenbank, aber streng getrennte Fachmodule mit eigener öffentlicher Schnittstelle. Neue Funktionen hängen sich an Ereignisse, statt bestehenden Code umzubauen.

## Technik

| Schicht         | Wahl                                                            |
| --------------- | --------------------------------------------------------------- |
| Sprache         | TypeScript (strict) überall                                     |
| Monorepo        | pnpm Workspaces + Turborepo                                     |
| API             | Hono auf Node.js, Validierung mit Zod                           |
| Datenbank       | PostgreSQL, Drizzle ORM, Migrationen als SQL                    |
| Hintergrundjobs | pg-boss – Warteschlange und Zeitpläne in PostgreSQL, kein Redis |
| Anmeldung       | better-auth: Argon2id, TOTP, Sitzungen                          |
| Oberfläche      | React, Vite, TanStack Router und Query, Tailwind CSS, Radix     |
| PDF             | @react-pdf/renderer hinter einer austauschbaren Schnittstelle   |
| Tests           | Vitest, Testcontainers mit echtem PostgreSQL, Playwright        |

## Aufbau

```
apps/api           Hono-Server und Hintergrunddienst
apps/web           React-Oberfläche
packages/contracts Zod-Schemas für API und Ereignisse („Vertrag zuerst“)
packages/domain    reine Fachlogik ohne Ein-/Ausgabe: Geld, Nummern, EÜR, Matching
packages/db        Drizzle-Schema, Migrationen, erfundene Beispieldaten
packages/pdf       Dokumentvorlagen und Renderer
infra/             Docker Compose, Caddy, Backup
website/           diese Website (VitePress)
```

## Regeln, die der Code durchsetzt

- **Modulgrenzen:** Ein Modul nutzt ein anderes nur über dessen `public.ts` oder über Ereignisse. ESLint prüft das.
- **Vertrag zuerst:** Schemas für API, Ereignisse und Tabellen stehen vor der Umsetzung.
- **Geld ist ein Integer in Cent.** Kein Float.
- **Festgeschrieben heißt unveränderlich:** korrigiert wird durch Storno oder Gegenbuchung, erzwungen durch Datenbank-Trigger.
- **Fachregeln haben IDs** (`R-…`) und je einen Test mit dieser ID.
- **Ereignisse über eine Outbox:** Fachdaten und Ereignis werden in derselben Transaktion geschrieben und mindestens einmal zugestellt.

## Lokal starten

Voraussetzungen: Node.js 24, pnpm 12 über Corepack, Docker.

```sh
git clone https://github.com/__REPO__.git billjack && cd billjack
corepack enable
cp .env.example .env && pnpm install
docker compose -f infra/docker-compose.dev.yml up -d && pnpm db:migrate
pnpm db:seed   # erfundener Beispiel-Arbeitsbereich
pnpm dev
```

Die Oberfläche läuft dann unter `http://127.0.0.1:5173`, die API unter `http://127.0.0.1:3000`, abgefangene Mails siehst du in Mailpit unter `http://127.0.0.1:8025`. Alle Ports sind nur an `127.0.0.1` gebunden.

## Vor einem Pull Request

```sh
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
```

- Bezeichner, Kommentare und Commit-Nachrichten auf Englisch; Texte der Oberfläche auf Deutsch.
- Commits im Stil `feat(scope): …`, `fix(…)`, `docs(…)`.
- **Nur erfundene Daten** in Tests und Beispielen: E-Mail-Adressen auf `.example`, IBANs mit `DE00`.
- Neue Abhängigkeiten brauchen einen Grund und eine freizügige Lizenz (MIT, Apache-2.0, BSD, ISC); `pnpm licenses:check` prüft das.

Die ausführlichen Regeln stehen in [`CONTRIBUTING.md`](__REPO_URL__/blob/main/CONTRIBUTING.md), Architekturentscheidungen in `docs/adr/`. Die technische Dokumentation (Architektur, Sicherheit, Datenmodell, Fachregeln) ist auf [Für Entwickler](/doku/fuer-entwickler) verlinkt.

## Diese Website

Die Website liegt unter `website/` und wird mit VitePress gebaut:

```sh
pnpm --filter @billjack/website docs:dev   # http://localhost:5199/billjack/
pnpm --filter @billjack/website build
```

Verbesserungen an Texten sind willkommen – jede Seite hat unten einen Link „Diese Seite auf GitHub verbessern“.
