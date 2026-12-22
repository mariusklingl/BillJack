<p align="center">
  <img src="website/public/logo.svg" alt="BillJack" width="96" height="96">
</p>

<h1 align="center">BillJack</h1>

<p align="center">
  <strong>Self-hosted invoicing and bookkeeping for freelancers and small businesses in Germany.</strong><br>
  Invoices, receipts, bank matching and the EÜR – on your own server, with an API, an MCP server and optional AI.
</p>

<p align="center">
  <a href="README.de.md">Deutsch</a> ·
  <a href="docs/operations.md">Install</a> ·
  <a href="docs/api.md">API</a> ·
  <a href="docs/mcp.md">MCP</a> ·
  <a href="docs/architecture.md">Architecture</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-0f766e">
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-3178c6">
  <img alt="Self-hosted with Docker Compose" src="https://img.shields.io/badge/self--hosted-Docker%20Compose-2496ed">
  <img alt="MCP server built in" src="https://img.shields.io/badge/MCP-built%20in-7c3aed">
  <img alt="Made for the German Kleinunternehmerregelung" src="https://img.shields.io/badge/%C2%A7%2019%20UStG-ready-f59e0b">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="website/public/screens/dashboard-dark.png">
    <img src="website/public/screens/dashboard.png" alt="The BillJack overview: profit of the year, open invoices, the small-business turnover guard and today's to-dos" width="900">
  </picture>
</p>

---

## Why BillJack

Cloud bookkeeping costs a monthly fee, keeps your books on someone else's servers and decides
what you can automate. BillJack turns that around:

- **Your data stays with you.** One `docker compose up` on your own server. No telemetry, no
  account with us, no vendor that can raise the price or shut down.
- **Built for German rules, not translated to them.** Kleinunternehmerregelung (§ 19 UStG) with a
  turnover guard, gapless invoice numbers, cancellations instead of edits, the cash-basis profit
  statement (EÜR) with its official line numbers, depreciation, the ten-day rule.
- **One click instead of ten.** Bank statements come in as CSV or CAMT.053, receipts by upload or
  straight from your mailbox, and BillJack proposes which payment belongs to which document. You
  confirm.
- **Open to assistants.** A scoped REST API, signed webhooks and a built-in
  [MCP server](docs/mcp.md): your AI assistant can look up open invoices or prepare a draft – and
  never do more than the token allows.
- **Books you can trust.** Finalised records cannot be changed – not by the app, not by a bug,
  not by SQL through the app's database role. Every change lands in a hash-chained audit log.

> BillJack is free software and does not replace a tax adviser. See [the note at the end](#a-note-on-tax-and-law).

## What it does

### Invoicing

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="website/public/screens/invoice-editor-dark.png">
  <img src="website/public/screens/invoice-editor.png" alt="Invoice editor with a live PDF preview" width="820">
</picture>

- **Invoices with a live PDF preview** and your logo, text templates with placeholders,
  discounts, units, a product catalogue, service period and payment terms.
- **Finalise = lock.** A finalised invoice gets its gapless number, a stored PDF with checksum and
  a snapshot of everything it shows. Corrections happen through **cancellation and credit notes**,
  never through editing.
- **Recurring invoices** (calendar month or date to date) that create drafts or finalise and send
  on their own – your choice per series.
- **Quotes** that turn into an invoice with one click, and **payment reminders** in stages.
- **E-invoices:** XRechnung (CII) export for every invoice; incoming XRechnung, ZUGFeRD and UBL
  files are read and pre-fill the receipt.
- **GiroCode** on the PDF, so customers pay by scanning.
- **Sending by e-mail** through your own SMTP account – with a preview and a deliberate click.
  Nothing leaves on its own unless you switch that on for a recurring series.

### Receipts and bank

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="website/public/screens/allocation-dark.png">
  <img src="website/public/screens/allocation.png" alt="The matching workspace: bank transactions on the left, proposed documents on the right" width="820">
</picture>

- **Receipts** by drag and drop, with categories that map to the EÜR, private share, reverse
  charge (§ 13b) and entertainment costs handled correctly.
- **Optional AI recognition:** add your own Anthropic API key in the settings and BillJack reads
  supplier, date, amounts and category from a PDF or photo. It only ever fills a **draft** – you
  finalise. No key, no AI, nothing leaves your server.
- **Mailbox inbox:** connect an IMAP mailbox (read-only) and invoices that arrive by e-mail show
  up as receipt drafts.
- **Bank import without a bank connection:** CAMT.053, a ready-made N26 profile and a column mapper
  for the CSV export of any bank. Duplicates are recognised by fingerprint.
- **Matching workspace:** BillJack proposes the invoice or receipt for each payment – partial
  payments, several documents per payment, cash discounts and small differences included.
- **Gap guard:** shows stretches of time for which no bank statement was imported, so nothing is
  missing at the end of the year.

### Taxes and reports

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="website/public/screens/euer-dark.png">
  <img src="website/public/screens/euer.png" alt="The EÜR with its lines, expandable down to the single booking" width="820">
</picture>

- **EÜR** (cash-basis profit statement) with the lines of the official form, expandable down to
  the single booking, with PDF and CSV export.
- **Year-end closing** with a checklist of blockers and hints; a closed year is locked.
- **Assets and depreciation** (straight-line, low-value assets), with the asset register.
- **Small-business guard:** warns in time before the turnover limits of § 19 UStG are reached.
- **Tax reserve:** an estimate of how much to put aside for income tax, with prepayment dates.
- **Overview** with profit, open items, deadlines and a to-do list collected from all modules.
- **Weekly brief** by e-mail: what is open, what is due, what needs your attention.

### Automation and integration

- **REST API** with tokens scoped to `read`, `draft`, `finalize`, `send` and `bank` –
  [docs/api.md](docs/api.md).
- **MCP server** at `/api/v1/mcp` for assistants such as Claude – [docs/mcp.md](docs/mcp.md).
- **Signed webhooks** for events such as "invoice finalised", "invoice paid" or "bank statement imported".
- **Global search** across contacts, invoices, receipts and bank lines.
- **Full export** of your workspace as a ZIP (CSV + JSON + all files, with checksums) and an
  export per tax year for your tax adviser. **Import** contacts, products and old invoices from
  another program and continue your number ranges where they stopped.

### More screens

|                                                                                                                      |                                                                                                                            |
| :------------------------------------------------------------------------------------------------------------------: | :------------------------------------------------------------------------------------------------------------------------: |
| <img src="website/public/screens/receipt-ai.png" alt="A receipt read by the AI, waiting to be accepted" width="410"> |     <img src="website/public/screens/send-dialog.png" alt="The e-mail preview before an invoice is sent" width="410">      |
|                               **AI recognition** fills a draft – you accept or decline                               |                                     **Sending** always shows the mail before it leaves                                     |
| <img src="website/public/screens/recurring.png" alt="A recurring invoice with its schedule and history" width="410"> |  <img src="website/public/screens/credit-note.png" alt="Cancelling an invoice with a cancellation document" width="410">   |
|                             **Recurring invoices** with schedule, automation and history                             |                                  **Cancellation** instead of editing a finalised invoice                                   |
|      <img src="website/public/screens/quote.png" alt="A quote that can be turned into an invoice" width="410">       | <img src="website/public/screens/api-settings.png" alt="API tokens with scopes, webhooks and the MCP address" width="410"> |
|                                      **Quotes** become invoices with one click                                       |                                      **API tokens, webhooks and MCP** in the settings                                      |

All pictures show invented demo data (`pnpm demo:seed`). There is a dark theme, and apart from
the invoice and receipt editors every page works on a phone. More in
[`docs/screenshots/`](docs/screenshots).

## How it compares

|                       | BillJack                                                                        | Typical cloud bookkeeping                    |
| --------------------- | ------------------------------------------------------------------------------- | -------------------------------------------- |
| Where your books live | on your own server                                                              | on the provider's servers                    |
| Price                 | free software; you pay for your server                                          | a monthly fee, often per user or per feature |
| Bank                  | you import statements (CSV, CAMT.053) – nobody else gets access to your account | live connection through a banking provider   |
| API, webhooks, MCP    | included, with scoped tokens                                                    | often a higher plan, or not available        |
| AI                    | optional, with your own key; fills drafts only                                  | built in, on the provider's terms            |
| Finalised records     | locked by the database itself, hash-chained audit log                           | depends on the provider                      |
| Leaving               | full export as open files at any time                                           | depends on the provider                      |

The honest trade-off: you run a server and import bank statements yourself. In return nothing
about your business leaves your hands.

## Quick start

You need a Linux server with Docker Compose 2.24+, a (sub)domain pointing to it and an SMTP
account for system mail.

```sh
git clone https://github.com/mariusklingl/BillJack.git billjack && cd billjack
cp infra/.env.production.example infra/.env && chmod 600 infra/.env   # set BILLJACK_DOMAIN and SMTP_*
sh infra/scripts/generate-secrets.sh                                  # strong secrets, never printed
docker compose -f infra/compose.production.yml up -d --build
```

Caddy fetches the TLS certificate on its own; PostgreSQL is reachable on the internal network
only. Creating the first user, running behind an existing reverse proxy, encrypted backups
(restic to SFTP, FTPS or a local folder), updates and restore are described step by step in the
**[operations handbook](docs/operations.md)** ([Deutsch](docs/betrieb.md)).

### Try it locally

```sh
cp .env.example .env && corepack enable && pnpm install
docker compose -f infra/docker-compose.dev.yml up -d && pnpm db:migrate && pnpm db:seed
pnpm dev
```

Web app at `http://127.0.0.1:5173`, API at `http://127.0.0.1:3000`, caught mails at
`http://127.0.0.1:8025`. `pnpm db:seed` loads an invented sample workspace; the sample sign-ins
are listed in `.env.example`. `pnpm demo:seed` fills a workspace with a whole invented business
year (invoices, receipts, bank statements) through the public API – the data behind the pictures
above. It writes only into a local, still empty workspace whose name you confirm with
`DEMO_CONFIRM`.

## Talk to your books

Create a token under **Einstellungen → API und Integrationen** and add BillJack to your MCP
client:

```json
{
  "mcpServers": {
    "billjack": {
      "type": "http",
      "url": "https://billjack.example/api/v1/mcp",
      "headers": { "Authorization": "Bearer YOUR_TOKEN" }
    }
  }
}
```

Then ask: _"Which invoices are overdue?"_, _"Prepare an invoice for Nordlicht GmbH, 12 hours of
consulting"_, _"How much did I earn this quarter?"_. A `read` token can only look; `draft` may
prepare drafts; finalising and sending need their own scopes – and nothing can be finalised by
accident.

## Security

BillJack holds invoices, bank statements and mailbox credentials, and it is meant to run on the
open internet. It is built accordingly:

| Area           | What is in place                                                                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in        | Argon2id, mandatory two-factor (TOTP) with recovery codes, leak check of passwords, rate limits, session list, re-authentication before sensitive actions |
| Access         | Every route needs a session and a workspace; roles owner / member / read-only; PostgreSQL row-level security as a second wall between workspaces          |
| Immutability   | Database triggers refuse changes to finalised invoices, receipts, bank lines, matches and closed years – even for the application's own database role     |
| Audit          | Hash-chained audit log of every change; number ranges without gaps                                                                                        |
| Secrets        | Mailbox passwords and API keys are encrypted with a master key (rotation supported), never returned by the API, never logged                              |
| Outbound calls | Mail, webhooks and AI calls are checked against private address ranges (SSRF protection)                                                                  |
| Operations     | Containers without root, read-only file systems, no capabilities; only the web server publishes ports; encrypted backups with a monthly restore test      |

Found a vulnerability? Please report it privately – see [SECURITY.md](SECURITY.md).

## Architecture

A modular monolith in TypeScript: every business module has the same anatomy on the server and in
the web app, talks to other modules only through their `public.ts` or through events, and brings
its own routes, jobs, to-do sources, export tables and MCP tools. Module boundaries are enforced
by lint.

```mermaid
flowchart LR
  subgraph Browser
    Web["Web app<br/>React · Vite · Tailwind"]
  end
  subgraph Server["Your server (Docker Compose)"]
    Caddy["Caddy<br/>TLS"] --> API["API<br/>Hono"]
    API --> PG[("PostgreSQL 17<br/>row-level security")]
    Worker["Worker<br/>jobs · events · mail"] --> PG
    API -. outbox events .-> Worker
    Backup["Backup<br/>restic, encrypted"] --> PG
  end
  Web --> Caddy
  Assistant["AI assistant<br/>(MCP client)"] --> Caddy
  Worker --> Mail["Your SMTP / IMAP"]
  Worker -. optional .-> AI["AI provider<br/>(your key)"]
```

```
apps/api            HTTP API and background worker (Hono, runs TypeScript directly on Node 24)
apps/web            web app (React 19, Vite, Tailwind 4) with its own UI library
packages/contracts  Zod schemas for API and events – contract first
packages/domain     pure business logic without I/O: tax rules, EÜR, matching, bank formats, e-invoices
packages/db         Drizzle schema, migrations, guards (immutability, row-level security)
packages/pdf        document templates and renderer
infra/              Docker Compose for development and production, Caddy, backup, restore
website/            the project website and user documentation (VitePress)
```

More in [docs/architecture.md](docs/architecture.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## Roadmap

BillJack already covers the daily work of a freelancer. Planned next:

- ZUGFeRD (PDF with embedded XML) for outgoing invoices, official validation of XRechnung files
- VAT (regular taxation) with advance returns, beyond the Kleinunternehmerregelung
- More import profiles for banks and for moving from other bookkeeping tools
- A CRM and lead module on top of the contacts

Ideas and bug reports are welcome in the issues; for larger changes please open a discussion
first. If BillJack is useful to you, a star helps others find it.

## Contributing

```sh
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
```

All four must pass. Integration tests run against a real PostgreSQL in Docker; every business
rule has an ID (`R-…`) and a test that carries it. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the
module anatomy, the rules for the UI library and how to add a module.

## A note on tax and law

BillJack implements German rules to the best of our knowledge and tests them, but it is software,
not advice. You remain responsible for your bookkeeping and your tax returns. If in doubt, ask a
tax adviser – the export for a tax year is made for exactly that.

## License

[GNU Affero General Public License v3.0](LICENSE). You may use, study, change and share BillJack;
if you offer a changed version as a service, you share your changes too.
