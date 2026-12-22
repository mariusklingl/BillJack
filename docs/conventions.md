# Conventions

Binding for everyone who writes code in this repository. The short version for newcomers is in
[`CONTRIBUTING.md`](../CONTRIBUTING.md); the structure of the system is in
[architecture.md](architecture.md).

---

## Language

- Code, identifiers, comments, commit messages: **English**.
- User-facing texts (interface, error messages for users) and the user documentation on the
  website: **German**, informal "du" form. The technical documentation in `docs/` is English.
- Business terms are translated by the [glossary](#glossary) – not freely.

## TypeScript

- `strict`; no `any`, no `as` to cast errors away, no `// @ts-ignore`. A suppression of a lint
  rule needs a reason in the same line.
- Derive types from Zod schemas (`z.infer`), do not maintain them twice.
- Named exports; no default exports except where a tool requires them.
- Files `kebab-case.ts`, React components `PascalCase.tsx`, tests `*.test.ts` next to the code.
- Errors: business errors are an `AppError` with a stable code
  (`INVOICE_ALREADY_FINALIZED`); never throw strings.
- The API runs with `node src/main.ts` (type stripping, ADR 0001): in API code **no JSX, no
  `enum`, no parameter properties**, and imports carry the `.ts` extension.

## Money, numbers, time

- Money: integer cents, field names end in `Cents`; helpers from `packages/domain/src/money`.
  Never a `number` with decimals, never `toFixed` for calculation.
- Business days as `YYYY-MM-DD` strings or `date` in the database; instants in UTC.
- "Today" always comes from `ctx.clock`, never from `new Date()` in business logic.
- Display through the formatters in `apps/web/src/ui/format` (`de-DE`).

## Backend module

- Layout as in [architecture.md](architecture.md) §4: `module.ts`, `routes.ts`, `service.ts`,
  `repo.ts`, `events.ts`, `public.ts`.
- `routes.ts` validates and calls the service – no logic, no database access. Every route starts
  with `access(…)` and validates with `validate(…)` ([security.md](security.md) §4, §6).
- `service.ts` opens transactions and emits events (`ctx.emit`) in the same transaction as the
  data change.
- `repo.ts` is the only place with Drizzle queries of the module; every query filters by
  `workspaceId`.
- Other modules: only `import … from '../<module>/public.ts'`. The kernel only through
  `kernel/index.ts`.
- State changes are actions of their own (`POST /:id/finalize`), not a generic status update.
- Pure calculation and decision logic belongs in `packages/domain` (no database, no HTTP).
- Database queries of one request run one after the other (one transaction, one connection).
- A business rule that calculates or blocks refers to its `R-…` ID
  ([business-rules.md](business-rules.md)) in a comment and has a test with that ID.
- Comments and tests also carry the feature ID (`INV-20`, `RCP-13`, `SCR-42` …) from
  [features.md](features.md) where they implement or check a feature; rule IDs (`R-…`) come from
  [business-rules.md](business-rules.md).

## Database

- One schema file per module: `packages/db/src/schema/<module>.ts`. Migrations are generated with
  drizzle-kit (`pnpm db:generate`), reviewed as SQL and committed; applied migrations are never
  edited. Guards and triggers are hand-written migrations (`*_guards.sql`).
- Every business table: `id` (UUIDv7), `workspace_id`, `created_at`, `updated_at`, row-level
  security ([data-model.md](data-model.md) §1).
- No hard delete of business data. Tables with triggers are not worked around.
- Indexes start with `workspace_id`.

## Tests

- Business rule → a test whose name carries the rule ID:
  `it('R-RE-03: finalize assigns number atomically', …)`.
- `packages/domain`: pure unit tests. Services: against a real PostgreSQL (Testcontainers,
  `@billjack/db/testing`). No mocks for the database.
- Every route has at least: success, validation error, `401` without a session, `404` for a
  foreign workspace.
- Test data is invented (fixtures in `packages/db/fixtures`). A test that only checks what the
  type already guarantees is not written.
- Web tests: a `console.error` (React warning, missing `key`, state change outside `act`) fails
  the test (`apps/web/src/test/setup.ts`). Whoever expects an error replaces `console.error`
  themselves (`vi.spyOn`).
- Error answers of the API in web tests are copied from the API's integration test or from the
  contract, never invented.
- Run only the tests you need while working (`pnpm --filter @billjack/api exec vitest run
src/modules/<module>`); run the whole suite once before a pull request.

## Git

- Commits in the style `feat(invoices): …`, `fix(…)`, `test(…)`, `refactor(…)`, `docs(…)`,
  `chore(…)`. Small commits that build on their own.
- Never commit: `.env*`, real customer data, secrets. A secret scan runs in CI; see
  [`CONTRIBUTING.md`](../CONTRIBUTING.md).

---

## UI

Goal: **one** clean component library that implements the design exactly and is reused
everywhere.

### Structure

```
apps/web/src/ui/
├── tokens.css        design tokens as CSS variables (light/dark) + Tailwind @theme – GENERATED
├── base.css          base type, the one focus ring, reduced motion
├── primitives/       Button, Input, MoneyInput, DateInput, Select, Combobox, Checkbox,
│                     Switch, Tabs, Badge, Dialog, Sheet, Menu, Tooltip, Toast, …
├── patterns/         PageHeader, DataTable, StatusTabs, EmptyState, UploadZone,
│                     SuggestionCard, Timeline, KeyValueList, DocumentViewer, …
├── layouts/          ListPage, DetailPage, EditorPage, WorkbenchPage, SettingsPage
├── format/           formatMoney, formatDate, formatRelativeDays
└── index.ts          the only import path for business modules – GENERATED (`pnpm --filter
                      @billjack/web ui:index`)
```

One building block = one folder `ui/<level>/<Name>/` with `<Name>.tsx`, `<Name>.gallery.tsx` (an
entry in `/dev/ui`), `<Name>.test.tsx` and `index.ts`. How to add one: `apps/web/src/ui/README.md`.

### Theme

- The design tokens are the **only** source of color, font, spacing, radius, shadow and motion.
  `tokens.css` is generated; do not edit it by hand.
- Tokens are named by their **role** (`--color-surface-raised`, `--color-text-muted`,
  `--color-status-overdue`), not by their look.
- Tailwind is mapped onto these variables with `@theme`. Components use theme classes only
  (`bg-surface-raised`, `text-muted`).
- Tailwind's own colors, font sizes, radii and shadows do not exist (`bg-red-500`, `text-lg`,
  `rounded-lg` produce nothing). Text colors: `text-default|muted|hint|disabled|on-accent`.
  Spacing only in the steps of the scale (head of `tokens.css`).
- Forbidden (enforced by lint, `packages/config/eslint/ui-rules.js`): hex and RGB values in
  components, arbitrary Tailwind values (`p-[13px]`, `bg-[#…]`), inline `style` for design,
  `!important`.
- Dark mode comes only from the variables – no `dark:` special cases in business modules.

### Building a block

- Variants through `cva` (class-variance-authority), merge classes with `cn()` (clsx +
  tailwind-merge).
- Behavior and accessibility come from Radix primitives; do not rebuild them.
- Consistent prop names across the library: `variant`, `size`, `tone`, `disabled`, `loading`,
  `asChild`.
- `className` is accepted and merged last – for layout from outside (spacing, width), not for
  redesigning.
- `ref` is passed through; native attributes are forwarded.
- Every block appears with all variants and states in the overview `/dev/ui`.

### Reuse before building

1. **Take the existing block** as it is.
2. **Compose existing blocks** (composition, `children`, slots).
3. **Extend an existing block** – a new variant or one or two extra props, if the new case is the
   same thing in another form.
4. **A new block** only if it is really something else, with a reason.

Better one `DataTable` with `density`, `selectable` and `footer` than three nearly equal tables.

### When a block does too much

Extending stops and splitting begins when one of these applies:

- more than about **8 own props** (without native attributes),
- more than **2 boolean switches** that change behavior (`isCompact`, `isInline`, `withFooter` …
  → use a `variant` or composition instead),
- props that exclude each other or only make sense together,
- a prop that exists for **one single caller**,
- `if` chains in the block that distinguish by caller.

Then: split into composable parts (`<Table><Table.Header/>…</Table>`) or two clearly named
blocks.

### Who may do what

- **Business modules** import only from `apps/web/src/ui`. They contain no basic blocks of their
  own and no design of their own.
- Module-specific compositions (for example `InvoiceItemsEditor`) live in
  `apps/web/src/modules/<module>/components/` and consist **only** of UI blocks.
- Changes to `apps/web/src/ui/**` are reviewed with extra care, because every module depends on
  them. If a block is missing, build it locally in `components/` from existing blocks, mark the
  place with `// UI-CANDIDATE: <what is missing>` and mention it in the pull request. When a
  second module needs the same, it moves into the library.

### Quality of a screen

- Every view has the states empty, loading (skeleton) and error.
- Everything is reachable by keyboard; focus is visible; meaning is never carried by color alone.
- Texts come from the language files, not from JSX.
- Server data only through TanStack Query; forms through React Hook Form with the Zod schema from
  `packages/contracts`.

### Web app: shell, modules, API

- A web module lives in `apps/web/src/modules/<name>/`: `module.ts` (manifest via `defineModule` –
  routes, navigation, commands, each with a permission) and `public.ts`. One line in
  `src/app/module-list.ts` registers it; a module changes nothing else in the shell.
- A navigation entry names its group (`section`, one of `NAV_SECTIONS` in
  `modules/kernel/public.ts`): `overview` (start page and work list, no heading), `sales`
  (Verkauf), `documents` (Belege & Bank), `taxes` (Steuern), `masterData` (Stammdaten), `manage`
  (Verwalten). The sidebar shows the groups in this order and sorts by `order` inside a group. A
  new group is a change to the shell, not to a module: prefer an existing one.
- Server calls only through `src/api` (typed client, one error type `ApiError`, cookies of the
  same origin only); forms through `src/forms` (`useApiForm`, `applyApiError`, `FormBanner`).
  Both are imported through their `index.ts`.
- `ApiError.details` carries everything the API puts into `details` (findings, header lines …):
  read it with a Zod schema before use; never read the response a second time.
- Filter row of a list (`ListPage` `filters`): every field gets its own width (`w-search-field`,
  `w-date-range`); periods with a `DateInput mode="range"`. A new `--size-*` in `tokens.css` is
  registered in `ui/lib/cn.ts` (a test compares them).
- Nothing confidential in `localStorage`/`sessionStorage` (only sidebar and theme). Tokens from
  mail links sit in the fragment and are read through `app/fragment-token.ts`; redirects only
  through `app/safe-redirect.ts`.
- Texts of a UI block: `<Name>.messages.ts` next to the block; `ui/i18n/de.ts` for shared texts;
  texts of the app in `src/i18n/app.ts`.

---

## Glossary

One term, one identifier. A new term is added here with the pull request that needs it.

| German (UI)                      | Code                                                     | Meaning                                                                       |
| -------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Arbeitsbereich / Mandant         | `workspace`                                              | one company with its data                                                     |
| Kontakt                          | `contact`                                                | person or organization (customer, supplier, lead …)                           |
| Rolle (eines Kontakts)           | `role`                                                   | `customer`, `supplier`, `partner`, `lead`                                     |
| Produkt / Leistung               | `product`                                                | catalog entry for items                                                       |
| Rechnung                         | `invoice` (`kind: 'invoice'`)                            | outgoing invoice                                                              |
| Rechnungskorrektur / Gutschrift  | `invoice` (`kind: 'correction'`), module `credit-notes`  | corrects an invoice in full or in part                                        |
| Storno                           | `correctionKind: 'cancellation'`                         | correction over the full amount                                               |
| Teilkorrektur                    | `correctionKind: 'partial'`                              | correction over a part                                                        |
| Position                         | `invoiceItem`, `receiptItem`                             | line of a document                                                            |
| Entwurf                          | `status: 'draft'`                                        | no number yet, freely editable                                                |
| Festschreiben                    | `finalize`, `finalizedAt`                                | assign number, seal PDF, immutable from then on                               |
| Offen / Teilbezahlt / Bezahlt    | `open` / `partially_paid` / `paid`                       | statuses; open amount = 0 means paid                                          |
| Storniert                        | `status: 'cancelled'`                                    |                                                                               |
| Überfällig                       | `isOverdue` (derived)                                    | open and past due – not a stored status                                       |
| Offener Betrag                   | `openCents`                                              |                                                                               |
| Fälligkeit / Zahlungsziel        | `dueDate` / `paymentTermDays`                            | due date / days from the invoice date                                         |
| Leistungsdatum / -zeitraum       | `serviceDate` / `servicePeriodStart`, `servicePeriodEnd` |                                                                               |
| Textvorlage / Platzhalter        | `textTemplate` / `placeholder`                           | variable in texts, for example the invoice number                             |
| Nummernkreis                     | `numberSequence`                                         | format + next number per kind                                                 |
| Wiederkehrende Rechnung / Abo    | `recurringTemplate`, `recurringRun`                      | a template that creates invoices; one execution for a period                  |
| Automatik-Stufe                  | `automation`                                             | `remind`, `draft`, `finalize`, `finalize_and_send`                            |
| Beleg                            | `receipt`                                                | incoming receipt: expense or other income                                     |
| Eigenbeleg                       | `source: 'self_made'`                                    | self-made substitute receipt (R-GOBD-09)                                      |
| Kategorie                        | `category`                                               | booking category with EÜR assignment                                          |
| Zahlungskonto                    | `paymentAccount`                                         | bank account, cash box ("Barkasse") or "paid privately"                       |
| Bewegung / Buchung               | `transaction`                                            | one line on a payment account                                                 |
| Verwendungszweck / Gegenpartei   | `reference` / `counterpartyName`, `counterpartyIban`     |                                                                               |
| Buchungstag / Wertstellung       | `bookingDate` / `valueDate`                              |                                                                               |
| Import / Importprofil            | `bankImport` / `importProfile`                           | an uploaded statement / format of a bank (`n26_csv`, `camt053`, `custom_csv`) |
| Fingerabdruck                    | `fingerprint`, `fingerprintSeq`                          | recognition of already imported lines                                         |
| Zuordnung                        | `allocation`                                             | amount of a movement ↔ invoice, receipt or category                           |
| Zuordnen / Lösen                 | `allocate` / `reverse`                                   | releasing = counter-entry                                                     |
| Direkt buchen                    | `kind: 'direct'`, `targetType: 'category'`               | assign a movement to a category without a receipt                             |
| Differenz ausbuchen              | `kind: 'writeoff'`                                       | settle a small amount without payment                                         |
| Erstattung                       | `kind: 'refund'`                                         | money flows in the opposite direction                                         |
| Privateinlage / Privatentnahme   | `private_deposit` / `private_withdrawal`                 | EÜR lines 107 / 106                                                           |
| Regel (Zuordnung)                | `allocationRule`                                         | "if … then category/contact"                                                  |
| Vorschlag                        | `suggestion`                                             | recommendation from a rule or AI, waits for a decision                        |
| Fähigkeit (KI)                   | `capability`                                             | for example `match_assist`, `receipt_extraction`                              |
| Arbeitsliste „Zu erledigen“      | `worklist`, `workItems`                                  | bundled open tasks                                                            |
| EÜR                              | `euer`                                                   | Einnahmenüberschussrechnung (cash-basis profit statement)                     |
| EÜR-Zeile / Kennzahl             | `lineNo` / `kennzahl`                                    | line in the form / code of the form                                           |
| EÜR-Position                     | `euerPosition`                                           | stable key that the yearly schema translates into line and code (R-EUR-02)    |
| Maßgebliches Datum               | `recognizedOn`                                           | inflow/outflow date that decides the EÜR year                                 |
| Jahr abschließen                 | `periodLock`, `euerSnapshot`                             |                                                                               |
| Kleinunternehmer                 | `taxMode: 'small_business'`                              | § 19 UStG                                                                     |
| Regelbesteuerung                 | `taxMode: 'standard'`                                    | prepared, not active                                                          |
| Steuerstatus                     | `taxStatusPeriod`                                        | time series of the tax status with validity (R-KU-03)                         |
| Gesamtumsatz                     | `totalTurnover`                                          | reference of the small-business limits (R-KU-06)                              |
| Leistungsort                     | `placeOfSupply`                                          | domestic / EU business / third country (R-KU-10)                              |
| Leistung aus dem Ausland (§ 13b) | `reverseCharge`                                          | receipt for which the user owes the VAT (R-KU-09)                             |
| Firmenprofil / Briefpapier       | `companyProfile` / `layoutSettings`                      | company data / design of the PDF documents                                    |
| Absender-/Empfänger-Kopie        | `issuer`, `recipient` (snapshot)                         | data stored in the document when it was finalized                             |
| Verlauf / Protokoll              | `auditLog`                                               | immutable                                                                     |
| Zeitleiste                       | `activities`, `Timeline`                                 | events on an object                                                           |
| Versandprotokoll / Mailkonto     | `mailMessage` / `mailAccount`                            |                                                                               |
