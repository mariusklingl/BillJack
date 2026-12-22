<p align="center">
  <img src="website/public/logo.svg" alt="BillJack" width="96" height="96">
</p>

<h1 align="center">BillJack</h1>

<p align="center">
  <strong>Rechnungen und Buchhaltung für Selbständige und kleine Unternehmen – auf deinem eigenen Server.</strong><br>
  Rechnungen, Belege, Bankabgleich und EÜR, mit API, MCP-Server und KI auf Wunsch.
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="docs/betrieb.md">Installation</a> ·
  <a href="docs/api.md">API</a> ·
  <a href="docs/mcp.md">MCP</a> ·
  <a href="docs/architecture.md">Architektur</a> ·
  <a href="CONTRIBUTING.md">Mitmachen</a>
</p>

<p align="center">
  <img alt="Lizenz: AGPL-3.0" src="https://img.shields.io/badge/Lizenz-AGPL--3.0-0f766e">
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-3178c6">
  <img alt="Selbst gehostet mit Docker Compose" src="https://img.shields.io/badge/selbst%20gehostet-Docker%20Compose-2496ed">
  <img alt="MCP-Server eingebaut" src="https://img.shields.io/badge/MCP-eingebaut-7c3aed">
  <img alt="Für die Kleinunternehmerregelung gemacht" src="https://img.shields.io/badge/%C2%A7%2019%20UStG-bereit-f59e0b">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="website/public/screens/dashboard-dark.png">
    <img src="website/public/screens/dashboard.png" alt="Die Übersicht von BillJack: Gewinn des Jahres, offene Rechnungen, Wächter für die Kleinunternehmergrenze und die Aufgaben von heute" width="900">
  </picture>
</p>

---

## Warum BillJack

Buchhaltung aus der Cloud kostet jeden Monat Geld, legt deine Bücher auf fremde Server und
bestimmt, was du automatisieren darfst. BillJack dreht das um:

- **Deine Daten bleiben bei dir.** Ein `docker compose up` auf deinem eigenen Server. Keine
  Telemetrie, kein Konto bei uns, kein Anbieter, der den Preis erhöht oder den Dienst einstellt.
- **Für deutsche Regeln gebaut, nicht dafür übersetzt.** Kleinunternehmerregelung (§ 19 UStG) mit
  Umsatzwächter, lückenlose Rechnungsnummern, Storno statt Ändern, die EÜR mit den Zeilen des
  amtlichen Vordrucks, Abschreibungen, Zehn-Tage-Regel.
- **Ein Klick statt zehn.** Kontoauszüge kommen als CSV oder CAMT.053, Belege per Upload oder
  direkt aus deinem Postfach – und BillJack schlägt vor, welche Zahlung zu welchem Dokument
  gehört. Du bestätigst.
- **Offen für Assistenten.** REST-API mit abgestuften Rechten, signierte Webhooks und ein
  eingebauter [MCP-Server](docs/mcp.md): Dein KI-Assistent schaut offene Rechnungen nach oder
  bereitet einen Entwurf vor – und kann nie mehr, als sein Token erlaubt.
- **Bücher, auf die du dich verlassen kannst.** Festgeschriebenes lässt sich nicht ändern – nicht
  von der App, nicht durch einen Fehler, nicht per SQL über die Datenbankrolle der App. Jede
  Änderung steht in einem Protokoll mit Hash-Kette.

> BillJack ist freie Software und ersetzt keine Steuerberatung. Siehe [Hinweis am Ende](#hinweis-zu-steuern-und-recht).

## Was es kann

### Rechnungen

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="website/public/screens/invoice-editor-dark.png">
  <img src="website/public/screens/invoice-editor.png" alt="Rechnungseditor mit PDF-Vorschau" width="820">
</picture>

- **Rechnungen mit PDF-Vorschau** und deinem Logo, Textvorlagen mit Platzhaltern, Rabatte,
  Einheiten, Produktkatalog, Leistungszeitraum und Zahlungsziel.
- **Festschreiben heißt sperren.** Eine festgeschriebene Rechnung bekommt ihre lückenlose Nummer,
  ein gespeichertes PDF mit Prüfsumme und einen Abzug aller Angaben. Korrigiert wird mit
  **Storno und Rechnungskorrektur**, nie durch Ändern.
- **Wiederkehrende Rechnungen** (Kalendermonat oder Termin zu Termin), die Entwürfe anlegen oder
  selbständig festschreiben und versenden – je Serie einstellbar.
- **Angebote**, aus denen mit einem Klick eine Rechnung wird, und **Zahlungserinnerungen** in
  Stufen.
- **E-Rechnung:** XRechnung (CII) als Export zu jeder Rechnung; eingehende XRechnungen,
  ZUGFeRD- und UBL-Dateien werden gelesen und füllen den Beleg vor.
- **GiroCode** auf dem PDF – deine Kundschaft zahlt per Scan.
- **Versand per E-Mail** über dein eigenes SMTP-Konto – mit Vorschau und einem bewussten Klick.
  Von selbst geht nichts raus, außer du schaltest das für eine Abo-Rechnung ausdrücklich ein.

### Belege und Bank

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="website/public/screens/allocation-dark.png">
  <img src="website/public/screens/allocation.png" alt="Der Zuordnungs-Arbeitsplatz: links die Bankbewegungen, rechts die vorgeschlagenen Dokumente" width="820">
</picture>

- **Belege** per Drag-and-drop, mit Kategorien, die zur EÜR passen; Privatanteil, § 13b und
  Bewirtungskosten werden richtig behandelt.
- **KI-Erkennung auf Wunsch:** Hinterlege in den Einstellungen deinen eigenen Anthropic-Schlüssel,
  und BillJack liest Lieferant, Datum, Beträge und Kategorie aus PDF oder Foto. Daraus entsteht
  immer nur ein **Entwurf** – festschreiben tust du. Ohne Schlüssel keine KI, und nichts verlässt
  deinen Server.
- **Posteingang:** Verbinde ein IMAP-Postfach (nur lesend), und Rechnungen, die per E-Mail
  kommen, erscheinen als Beleg-Entwürfe.
- **Bankimport ohne Bankanbindung:** CAMT.053, ein fertiges N26-Profil und eine Spaltenzuordnung für den
  CSV-Export jeder Bank. Dubletten erkennt BillJack am Fingerabdruck.
- **Zuordnungs-Arbeitsplatz:** BillJack schlägt zu jeder Zahlung die passende Rechnung oder den
  passenden Beleg vor – auch bei Teilzahlungen, mehreren Dokumenten je Zahlung, Skonto und
  kleinen Differenzen.
- **Lückenwächter:** zeigt Zeiträume, für die kein Kontoauszug importiert wurde – damit am
  Jahresende nichts fehlt.

### Steuern und Auswertungen

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="website/public/screens/euer-dark.png">
  <img src="website/public/screens/euer.png" alt="Die EÜR mit ihren Zeilen, aufklappbar bis zur einzelnen Buchung" width="820">
</picture>

- **EÜR** mit den Zeilen des amtlichen Vordrucks, aufklappbar bis zur einzelnen Buchung, mit
  PDF- und CSV-Export.
- **Jahresabschluss** mit Prüfliste aus Blockern und Hinweisen; ein abgeschlossenes Jahr ist
  gesperrt.
- **Anlagen und Abschreibung** (linear, geringwertige Wirtschaftsgüter) mit Anlagenverzeichnis.
- **Kleinunternehmer-Wächter:** warnt rechtzeitig, bevor die Umsatzgrenzen des § 19 UStG
  erreicht sind.
- **Steuer-Rücklage:** eine Schätzung, wie viel du für die Einkommensteuer zurücklegen solltest,
  mit den Terminen der Vorauszahlungen.
- **Übersicht** mit Gewinn, offenen Posten, Fristen und einer Aufgabenliste aus allen Modulen.
- **Wochenbrief** per E-Mail: was offen ist, was fällig wird, was deine Aufmerksamkeit braucht.

### Automatisierung und Anbindung

- **REST-API** mit Tokens für `read`, `draft`, `finalize`, `send` und `bank` –
  [docs/api.md](docs/api.md).
- **MCP-Server** unter `/api/v1/mcp` für Assistenten wie Claude – [docs/mcp.md](docs/mcp.md).
- **Signierte Webhooks** für Ereignisse wie „Rechnung festgeschrieben“, „Rechnung bezahlt“ oder „Kontoauszug importiert“.
- **Suche** über Kontakte, Rechnungen, Belege und Bankbewegungen.
- **Gesamtexport** deines Arbeitsbereichs als ZIP (CSV + JSON + alle Dateien, mit Prüfsummen) und
  ein Export je Steuerjahr für die Steuerberatung. **Datenübernahme:** Kontakte, Produkte und
  alte Rechnungen aus einem anderen Programm importieren und die Nummernkreise dort fortsetzen,
  wo sie aufgehört haben.

### Weitere Ansichten

|                                                                                                                                  |                                                                                                                             |
| :------------------------------------------------------------------------------------------------------------------------------: | :-------------------------------------------------------------------------------------------------------------------------: |
| <img src="website/public/screens/receipt-ai.png" alt="Ein von der KI gelesener Beleg, der auf die Übernahme wartet" width="410"> | <img src="website/public/screens/send-dialog.png" alt="Die Mail-Vorschau, bevor eine Rechnung verschickt wird" width="410"> |
|                               **KI-Erkennung** füllt einen Entwurf – du übernimmst oder lehnst ab                                |                                    **Versand** zeigt die Mail immer, bevor sie rausgeht                                     |
|          <img src="website/public/screens/recurring.png" alt="Eine Abo-Rechnung mit Zeitplan und Verlauf" width="410">           |        <img src="website/public/screens/credit-note.png" alt="Storno einer Rechnung mit Stornorechnung" width="410">        |
|                                **Wiederkehrende Rechnungen** mit Zeitplan, Automatik und Verlauf                                 |                                  **Storno** statt Ändern einer festgeschriebenen Rechnung                                   |
|          <img src="website/public/screens/quote.png" alt="Ein Angebot, aus dem eine Rechnung werden kann" width="410">           | <img src="website/public/screens/api-settings.png" alt="API-Tokens mit Rechten, Webhooks und die MCP-Adresse" width="410">  |
|                                         **Angebote** werden mit einem Klick zur Rechnung                                         |                                    **API-Tokens, Webhooks und MCP** in den Einstellungen                                    |

Alle Bilder zeigen erfundene Demo-Daten (`pnpm demo:seed`). Es gibt ein dunkles Thema, und bis
auf den Rechnungs- und den Beleg-Editor funktioniert jede Seite am Telefon. Mehr unter
[`docs/screenshots/`](docs/screenshots).

## Im Vergleich

|                        | BillJack                                                                                   | Übliche Cloud-Buchhaltung                    |
| ---------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------- |
| Wo deine Bücher liegen | auf deinem eigenen Server                                                                  | auf den Servern des Anbieters                |
| Preis                  | freie Software; du zahlst deinen Server                                                    | Monatsgebühr, oft je Nutzer oder je Funktion |
| Bank                   | du importierst Kontoauszüge (CSV, CAMT.053) – niemand sonst bekommt Zugriff auf dein Konto | Live-Anbindung über einen Bankdienstleister  |
| API, Webhooks, MCP     | dabei, mit abgestuften Tokens                                                              | oft erst im teureren Tarif oder gar nicht    |
| KI                     | auf Wunsch, mit eigenem Schlüssel; füllt nur Entwürfe                                      | eingebaut, zu den Bedingungen des Anbieters  |
| Festgeschriebenes      | von der Datenbank selbst gesperrt, Protokoll mit Hash-Kette                                | je nach Anbieter                             |
| Weggehen               | Gesamtexport in offenen Dateien, jederzeit                                                 | je nach Anbieter                             |

Der ehrliche Preis dafür: Du betreibst einen Server und importierst Kontoauszüge selbst. Dafür
verlässt nichts über dein Geschäft deine Hände.

## Schnellstart

Du brauchst einen Linux-Server mit Docker Compose ab 2.24, eine (Sub-)Domain, die auf ihn zeigt,
und ein SMTP-Konto für System-Mails.

```sh
git clone https://github.com/mariusklingl/BillJack.git billjack && cd billjack
cp infra/.env.production.example infra/.env && chmod 600 infra/.env   # BILLJACK_DOMAIN und SMTP_* setzen
sh infra/scripts/generate-secrets.sh                                  # starke Geheimnisse, nie angezeigt
docker compose -f infra/compose.production.yml up -d --build
```

Caddy holt das TLS-Zertifikat selbst; PostgreSQL ist nur im internen Netz erreichbar. Den ersten
Zugang anlegen, der Betrieb hinter einem vorhandenen Reverse Proxy, verschlüsselte Backups
(restic nach SFTP, FTPS oder in einen lokalen Ordner), Updates und Wiederherstellung stehen
Schritt für Schritt im **[Betriebshandbuch](docs/betrieb.md)**.

### Lokal ausprobieren

```sh
cp .env.example .env && corepack enable && pnpm install
docker compose -f infra/docker-compose.dev.yml up -d && pnpm db:migrate && pnpm db:seed
pnpm dev
```

Web-App unter `http://127.0.0.1:5173`, API unter `http://127.0.0.1:3000`, abgefangene Mails unter
`http://127.0.0.1:8025`. `pnpm db:seed` lädt einen erfundenen Beispiel-Arbeitsbereich; die
Beispiel-Zugänge stehen in `.env.example`. `pnpm demo:seed` füllt einen Arbeitsbereich über die
öffentliche API mit einem ganzen erfundenen Geschäftsjahr (Rechnungen, Belege, Kontoauszüge) –
das sind die Daten hinter den Bildern oben. Es schreibt nur in einen lokalen, noch leeren
Arbeitsbereich, dessen Namen du mit `DEMO_CONFIRM` bestätigst.

## Sprich mit deinen Büchern

Lege unter **Einstellungen → API und Integrationen** ein Token an und trage BillJack in deinem
MCP-Client ein:

```json
{
  "mcpServers": {
    "billjack": {
      "type": "http",
      "url": "https://billjack.example/api/v1/mcp",
      "headers": { "Authorization": "Bearer DEIN_TOKEN" }
    }
  }
}
```

Dann frag: _„Welche Rechnungen sind überfällig?“_, _„Bereite eine Rechnung für die Nordlicht GmbH
vor, 12 Stunden Beratung“_, _„Wie viel habe ich in diesem Quartal verdient?“_. Ein Token mit
`read` kann nur lesen, `draft` darf Entwürfe vorbereiten; Festschreiben und Versenden brauchen
eigene Rechte – aus Versehen wird nichts festgeschrieben.

## Sicherheit

BillJack verwaltet Rechnungen, Kontoauszüge und Zugangsdaten zu Postfächern und soll im offenen
Internet laufen. So ist es gebaut:

| Bereich            | Was eingebaut ist                                                                                                                                                       |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anmeldung          | Argon2id, verpflichtender zweiter Faktor (TOTP) mit Wiederherstellungscodes, Prüfung auf geleakte Passwörter, Rate-Limits, Sitzungsliste, erneute Anmeldung vor Heiklem |
| Zugriff            | Jede Route braucht Sitzung und Arbeitsbereich; Rollen Eigentümer / Mitglied / Nur-Lesen; Zeilen-Sicherheit in PostgreSQL als zweite Wand zwischen Arbeitsbereichen      |
| Unveränderlichkeit | Datenbank-Trigger verweigern Änderungen an festgeschriebenen Rechnungen, Belegen, Bankzeilen, Zuordnungen und abgeschlossenen Jahren – auch der Datenbankrolle der App  |
| Protokoll          | Änderungsprotokoll mit Hash-Kette; Nummernkreise ohne Lücken                                                                                                            |
| Geheimnisse        | Postfach-Passwörter und API-Schlüssel sind mit einem Hauptschlüssel verschlüsselt (Wechsel möglich), werden nie von der API ausgegeben und nie protokolliert            |
| Ausgehende Aufrufe | Mail, Webhooks und KI-Aufrufe werden gegen private Adressbereiche geprüft (Schutz vor SSRF)                                                                             |
| Betrieb            | Container ohne Root, schreibgeschützte Dateisysteme, keine Capabilities; nur der Webserver öffnet Ports; verschlüsselte Backups mit monatlichem Wiederherstellungstest  |

Eine Lücke gefunden? Bitte vertraulich melden – siehe [SECURITY.md](SECURITY.md).

## Architektur

Ein modularer Monolith in TypeScript: Jedes Fachmodul hat auf dem Server und in der Web-App
denselben Aufbau, spricht mit anderen Modulen nur über deren `public.ts` oder über Ereignisse und
bringt eigene Routen, Jobs, Aufgaben-Quellen, Export-Tabellen und MCP-Werkzeuge mit. Die
Modulgrenzen erzwingt der Linter.

```mermaid
flowchart LR
  subgraph Browser
    Web["Web-App<br/>React · Vite · Tailwind"]
  end
  subgraph Server["Dein Server (Docker Compose)"]
    Caddy["Caddy<br/>TLS"] --> API["API<br/>Hono"]
    API --> PG[("PostgreSQL 17<br/>Zeilen-Sicherheit")]
    Worker["Worker<br/>Jobs · Ereignisse · Mail"] --> PG
    API -. Outbox-Ereignisse .-> Worker
    Backup["Backup<br/>restic, verschlüsselt"] --> PG
  end
  Web --> Caddy
  Assistant["KI-Assistent<br/>(MCP-Client)"] --> Caddy
  Worker --> Mail["Dein SMTP / IMAP"]
  Worker -. auf Wunsch .-> AI["KI-Anbieter<br/>(dein Schlüssel)"]
```

```
apps/api            HTTP-API und Hintergrunddienst (Hono, TypeScript direkt auf Node 24)
apps/web            Web-App (React 19, Vite, Tailwind 4) mit eigener UI-Bibliothek
packages/contracts  Zod-Schemas für API und Ereignisse – Vertrag zuerst
packages/domain     reine Fachlogik ohne Ein-/Ausgabe: Steuerregeln, EÜR, Zuordnung, Bankformate, E-Rechnung
packages/db         Drizzle-Schema, Migrationen, Sperren (Unveränderlichkeit, Zeilen-Sicherheit)
packages/pdf        Dokumentvorlagen und Renderer
infra/              Docker Compose für Entwicklung und Betrieb, Caddy, Backup, Wiederherstellung
website/            Projekt-Website und Anwender-Doku (VitePress)
```

Mehr in [docs/architecture.md](docs/architecture.md) und [CONTRIBUTING.md](CONTRIBUTING.md)
(beide englisch).

## Fahrplan

BillJack deckt den Alltag von Selbständigen bereits ab. Als Nächstes geplant:

- ZUGFeRD (PDF mit eingebettetem XML) für ausgehende Rechnungen, amtliche Validierung der
  XRechnung-Dateien
- Umsatzsteuer (Regelbesteuerung) mit Voranmeldung, über die Kleinunternehmerregelung hinaus
- weitere Import-Profile für Banken und für den Umzug aus anderen Buchhaltungsprogrammen
- ein CRM- und Lead-Modul auf Basis der Kontakte

Ideen und Fehlerberichte sind in den Issues willkommen; bei größeren Änderungen bitte zuerst eine
Diskussion eröffnen. Wenn dir BillJack hilft: Ein Stern hilft anderen, es zu finden.

## Mitmachen

```sh
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
```

Alle vier müssen grün sein. Integrationstests laufen gegen ein echtes PostgreSQL in Docker; jede
Fachregel hat eine ID (`R-…`) und einen Test, der sie trägt. In
[CONTRIBUTING.md](CONTRIBUTING.md) stehen der Aufbau der Module, die Regeln der UI-Bibliothek und
wie ein neues Modul entsteht.

## Hinweis zu Steuern und Recht

BillJack setzt deutsche Regeln nach bestem Wissen um und testet sie – es ist aber Software und
keine Beratung. Für deine Buchführung und deine Steuererklärungen bleibst du selbst
verantwortlich. Im Zweifel frag eine Steuerberatung; der Export je Steuerjahr ist genau dafür
gemacht.

## Lizenz

[GNU Affero General Public License v3.0](LICENSE). Du darfst BillJack nutzen, untersuchen, ändern
und weitergeben; wer eine geänderte Fassung als Dienst anbietet, gibt auch seine Änderungen weiter.
