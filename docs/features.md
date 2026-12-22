# Features

The feature list of BillJack. Every feature has an ID (`INV-20`, `RCP-13`, `ALC-07` …) that code
comments, tests and the screen list refer to. **A test or a comment carries the feature ID** it
belongs to; search the repository for the ID to find the code. Rules that calculate or block have a
second kind of ID (`R-…`) and live in [business-rules.md](business-rules.md); how the parts fit
together is described in [architecture.md](architecture.md).

**Status**

| Status         | Meaning                                                                    |
| -------------- | -------------------------------------------------------------------------- |
| `built`        | found in the code (route, page, job) and covered by tests                  |
| `partly built` | part of it exists; the table says in half a sentence what is still missing |
| `planned`      | not in the code yet; the architecture leaves room for it                   |

What is deliberately **not** planned is listed at the end in [Not planned](#not-planned).

Feature IDs are stable but not gap-free: some numbers were never used, and a few features were
merged into a neighbour. The code is the reference; if a row and the code disagree, the code wins.

---

## Product principles

1. **One work list instead of scattered counters.** "To do" bundles payments without a receipt,
   receipts without a payment, overdue invoices, recurring invoices ready to be created and failed
   mails.
2. **Allocating is the core work and must take seconds.** A dedicated workbench with suggestions, a
   stated reason for each ("same amount, invoice number in the reference"), keyboard control and
   confirming sure matches in bulk.
3. **Preview instead of flying blind.** The invoice editor shows the PDF next to the form; an import
   shows what it will do before it does it.
4. **Every number can be explained.** From an EÜR line down to the single booking and its receipt.
5. **One design system.** Every screen is built from the same UI library.
6. **Keyboard first.** A command palette (⌘K) and shortcuts for the main actions.
7. **Your data belongs to you.** A complete export at any time, a traceable history, no black box.
8. **Ready for AI.** Wherever a rule suggests something today, a model can suggest it – same
   screen, same control, always only a suggestion that a person confirms, and switchable per
   workspace.

---

## 1. Platform (`kernel`)

| ID     | Feature                                                                                                                                                                                                        | Status                                                                                            |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| PLT-01 | Sign-in with password and mandatory two-factor authentication (TOTP), recovery codes, password reset                                                                                                           | built                                                                                             |
| PLT-02 | Session overview, ending single sessions, signing out everywhere, automatic sign-out                                                                                                                           | built                                                                                             |
| PLT-03 | Passkeys (WebAuthn) as a more convenient sign-in                                                                                                                                                               | planned                                                                                           |
| PLT-04 | Command palette / global search (⌘K) over contacts, products, invoices, corrections, receipts and bank transactions                                                                                            | built                                                                                             |
| PLT-05 | Work list "To do" (`/work`)                                                                                                                                                                                    | built                                                                                             |
| PLT-06 | History: a complete log of all actions, filterable; as a timeline on every document and contact                                                                                                                | built                                                                                             |
| PLT-07 | Tags on contacts, invoices and receipts                                                                                                                                                                        | planned                                                                                           |
| PLT-08 | In-app notifications (job failed, subscription invoice created, mail not delivered)                                                                                                                            | partly built: such cases appear in the work list and in the brief by mail; no notification centre |
| PLT-09 | Light and dark mode; usable on a phone (upload a receipt photo)                                                                                                                                                | partly built: light/dark mode; no dedicated phone layout or camera capture                        |
| PLT-10 | Several users per workspace with the roles owner, member and read-only                                                                                                                                         | built                                                                                             |
| PLT-11 | API tokens with rights per token (read · create drafts · finalize), public API, webhooks                                                                                                                       | built                                                                                             |
| PLT-12 | Tasks on documents                                                                                                                                                                                             | planned                                                                                           |
| PLT-13 | Invite members (link by mail, expires), change a role, remove; switch workspace                                                                                                                                | built                                                                                             |
| PLT-14 | Instance administration: create and disable workspaces and users; registration is closed                                                                                                                       | partly built: first-run setup and the instance API; no administration screen                      |
| PLT-15 | MCP server: drive BillJack from an AI assistant (contacts, invoice drafts, receipts, figures) through the same services, checks and rights as the interface; sending and finalizing need their own token right | built                                                                                             |

## 2. Overview (`dashboard`)

| ID     | Feature                                                                                                                                                | Status  |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| DSH-01 | Quick actions: write an invoice, upload a receipt, allocate payments, import a CSV                                                                     | built   |
| DSH-02 | Profit, income and expenses with a monthly chart and a period choice                                                                                   | built   |
| DSH-03 | Outstanding invoices: overdue / open, with a jump into the filtered list                                                                               | built   |
| DSH-04 | Small-business guard: the year's turnover against the two limits of § 19 UStG (prior-year limit and the hard limit in the current year), with warnings | built   |
| DSH-05 | Account balances and latest payments                                                                                                                   | built   |
| DSH-06 | Completeness: payments without a receipt, receipts without a payment – the entry into the work list                                                    | built   |
| DSH-07 | Next recurring invoices (coming 30 days)                                                                                                               | built   |
| DSH-08 | Top customers, top expense categories, turnover per product                                                                                            | planned |

## 3. Contacts (`contacts`)

| ID     | Feature                                                                                       | Status                                                                                                   |
| ------ | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| CON-01 | List with role tabs (all, customers, suppliers, partners, prospects), search, filter, export  | partly built: tabs, search and sorting; no export of the contact list                                    |
| CON-02 | Person or organization; a person can belong to an organization                                | built                                                                                                    |
| CON-03 | Person fields: salutation, title, first name, last name, name addition, position              | built                                                                                                    |
| CON-04 | Consecutive customer number from a number range, changeable                                   | built                                                                                                    |
| CON-05 | Several addresses with a type; one marked as the billing address                              | built                                                                                                    |
| CON-06 | Several phone numbers, e-mail addresses, websites; one e-mail marked as the invoice recipient | built                                                                                                    |
| CON-07 | Terms per contact: a different payment term, default text templates                           | partly built: payment term per contact; no default text template per contact                             |
| CON-08 | Bank account (IBAN) of the contact – used when matching payments                              | built                                                                                                    |
| CON-09 | Contact detail page: master data, open items, turnover, all documents, timeline               | built                                                                                                    |
| CON-10 | Archive instead of delete once documents exist                                                | built                                                                                                    |
| CON-11 | Roles as a multi-selection including "prospect"; free additional fields                       | built                                                                                                    |
| CON-12 | CSV import, duplicate check                                                                   | partly built: CSV import with a dry run, a re-run creates nothing (see MIG-01); no review of look-alikes |
| CON-13 | Debtor / creditor number, e-invoice as the default                                            | planned (the column exists, the API does not use it yet)                                                 |

## 4. Products and services (`catalog`)

| ID     | Feature                                                                                         | Status      |
| ------ | ----------------------------------------------------------------------------------------------- | ----------- |
| PRD-01 | List with search; article or service                                                            | built       |
| PRD-02 | Article number from a number range, name, description, default unit, sales price, internal note | built       |
| PRD-03 | Maintainable unit list (piece, hour, month, flat rate …)                                        | built       |
| PRD-04 | Archive instead of delete                                                                       | built       |
| PRD-05 | Purchase price, further units with a factor                                                     | planned     |
| PRD-06 | Stock, reorder level                                                                            | not planned |

## 5. Invoices (`invoices`)

| ID     | Feature                                                                                                                                                                             | Status                                                                                                                   |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| INV-01 | List: status, due date ("since N days" / struck through), number with a lock, customer and subject, date, amount, open; sum of open invoices                                        | built                                                                                                                    |
| INV-02 | Status tabs (all, draft, open, overdue, partly paid, paid, cancelled); search, filter (period, customer), CSV export                                                                | built                                                                                                                    |
| INV-03 | Editor – recipient: choose a contact or create one on the spot; the address is copied into the invoice and can be changed there                                                     | built                                                                                                                    |
| INV-04 | Editor – invoice data: invoice date, delivery date **or** service period, invoice number (preview of the next), reference, payment term as a date and as days (coupled, default 14) | built                                                                                                                    |
| INV-05 | Editor – subject, header text, footer text with placeholders and a choice of text templates                                                                                         | built                                                                                                                    |
| INV-06 | Editor – items: search a product or free text, multi-line description, quantity, unit, price, discount (% or amount), sortable; total discount                                      | built                                                                                                                    |
| INV-07 | Small-business mode: no VAT, mandatory notice in the totals block, tax fields hidden instead of locked                                                                              | built                                                                                                                    |
| INV-08 | Live PDF preview next to the editor                                                                                                                                                 | built                                                                                                                    |
| INV-09 | A draft is saved automatically; drafts have no number yet                                                                                                                           | built                                                                                                                    |
| INV-10 | Check before finalizing: are the mandatory details complete (company profile, tax number, recipient address, service date, at least one item)                                       | built                                                                                                                    |
| INV-11 | **Finalize**: the number is assigned, the PDF is rendered and sealed, the invoice is unchangeable from then on                                                                      | built                                                                                                                    |
| INV-12 | Detail page: PDF view, key figures, payments, delivery history, timeline, actions                                                                                                   | built                                                                                                                    |
| INV-13 | Send by e-mail (see section 11), download the PDF                                                                                                                                   | built                                                                                                                    |
| INV-14 | Record a payment by hand (for example cash) or allocate it from the list                                                                                                            | partly built: payments are allocated from a bank line or a cash movement; no shortcut on the invoice list                |
| INV-15 | Duplicate; "use as a template for a recurring invoice"                                                                                                                              | built                                                                                                                    |
| INV-16 | Payment reminder by e-mail from an overdue invoice (template, without a fee)                                                                                                        | built (module `dunning`, first level)                                                                                    |
| INV-17 | Attachments to invoices, internal note                                                                                                                                              | planned                                                                                                                  |
| INV-18 | Dunning with levels and fees                                                                                                                                                        | built (levels and fees are what the person enters; BillJack derives none)                                                |
| INV-19 | Advance / final invoice                                                                                                                                                             | planned (the document type is reserved)                                                                                  |
| INV-20 | Outgoing e-invoice, checked against the official rules – voluntary for small businesses                                                                                             | partly built: XRechnung 3.0 as CII is written; ZUGFeRD / UBL are not; not yet validated with the official validator      |
| INV-21 | Cash discount, foreign currency, net price entry, tax rates (after a switch to regular taxation)                                                                                    | planned                                                                                                                  |
| INV-22 | Upload an invoice created elsewhere                                                                                                                                                 | partly built: old invoices can be taken over as unchangeable documents (see MIG-04)                                      |
| INV-23 | Offers, order confirmations, delivery notes                                                                                                                                         | partly built: offers (finalize, accept, reject, revise, convert into an invoice); no order confirmation or delivery note |
| INV-24 | Place of supply per invoice (domestic / EU business / third country) with a suggestion from the contact and a notice text                                                           | built                                                                                                                    |
| INV-25 | Block on showing tax in small-business documents; limit warning when finalizing                                                                                                     | built                                                                                                                    |

## 6. Cancellation and credit notes (`credit-notes`)

| ID     | Feature                                                                                                                                                          | Status  |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| COR-01 | **Cancel with one click**: creates a correction invoice for the full amount, refers to the original invoice, sets it to "cancelled"                              | built   |
| COR-02 | **Partial correction (credit note)**: the reference invoice is mandatory, a reason can be chosen (reduced service, later discount, return …), items are free     | built   |
| COR-03 | Own number range (`GU-…`), own default subject and text                                                                                                          | built   |
| COR-04 | The open amount of the original invoice drops automatically; for an invoice that is already paid a refund claim arises to which the return transfer is allocated | built   |
| COR-05 | Finalizing, PDF and sending as with invoices; the link is visible in both documents                                                                              | built   |
| COR-06 | Cancel + new invoice as a guided flow ("issue a corrected invoice")                                                                                              | planned |

## 7. Recurring invoices (`recurring`)

| ID     | Feature                                                                                                                      | Status  |
| ------ | ---------------------------------------------------------------------------------------------------------------------------- | ------- |
| REC-01 | List: status, customer, start, end, interval, next invoice ("in N days"), amount; tabs all / active / paused / ready / ended | built   |
| REC-02 | Edit the template in the invoice editor (same fields, placeholders instead of a number)                                      | built   |
| REC-03 | Interval: every N days / weeks / months / years; start date, optional end date                                               | built   |
| REC-04 | Service period rule (calendar month, run date to the day before the next run, previous month, none)                          | built   |
| REC-05 | Automation in stages: only remind · create a draft · finalize · finalize and send                                            | built   |
| REC-06 | "Generate now", pause, resume, end                                                                                           | built   |
| REC-07 | Preview of the next dates with date and service period                                                                       | built   |
| REC-08 | Run history per template with a link to the created invoice; failures visible and repeatable; no run is created twice        | built   |
| REC-09 | Price change from a date on, without creating the template again                                                             | planned |
| REC-10 | Recurring / expected receipts (for example a monthly software subscription → "receipt missing")                              | planned |

## 8. Receipts – expenses and other income (`receipts`)

| ID     | Feature                                                                                                                                         | Status                                                                                               |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| RCP-01 | List with an upload zone (several files: PDF, PNG, JPG, XML), status tabs, search, filter, export                                               | built                                                                                                |
| RCP-02 | Columns: status, due date, receipt number, supplier / customer, added, receipt date, amount, open, category                                     | built                                                                                                |
| RCP-03 | Two-part editor: receipt preview on the left, form on the right                                                                                 | built                                                                                                |
| RCP-04 | Fields: expense / income, receipt number, receipt date, supplier / customer (contact or free name), delivery date or period, due date, note     | partly built: no tags (see PLT-07)                                                                   |
| RCP-05 | Items: category, amount, description; several items (splitting across categories)                                                               | built                                                                                                |
| RCP-06 | Category picker: favourites, recently used, search by keyword; with an explanatory text and the visible EÜR line                                | built                                                                                                |
| RCP-07 | Foreign currency: original amount and currency on the receipt; the EUR amount of the payment is booked                                          | built                                                                                                |
| RCP-08 | "How was it paid?" while capturing: via bank account (allocate later) · cash · paid privately (with the payment date)                           | built                                                                                                |
| RCP-09 | Create a receipt from a bank transaction, prefilled (date, partner, amount, reference) and allocated at once                                    | built                                                                                                |
| RCP-10 | Draft → finalize (unchangeable from then on; a correction is a cancellation of the receipt)                                                     | built                                                                                                |
| RCP-11 | Duplicate warning (same file, same receipt number + supplier) – a warning, never a refusal                                                      | built                                                                                                |
| RCP-12 | Self-made receipt when no receipt exists                                                                                                        | built (see RCP-20)                                                                                   |
| RCP-13 | Read an e-invoice: the XRechnung / ZUGFeRD XML (CII or UBL, or embedded in a PDF) fills the form; the XML is kept as the original               | built                                                                                                |
| RCP-14 | AI reads a PDF / photo and suggests supplier, date, amount, category – always a suggestion, switchable per workspace                            | built                                                                                                |
| RCP-15 | Receipt inbox: invoices from the connected mailbox land as receipt drafts, are read and compared with bank movements                            | built                                                                                                |
| RCP-16 | Fixed assets: low-value asset detection while capturing, create from a receipt item, straight-line depreciation, register for the EÜR, disposal | built                                                                                                |
| RCP-17 | Cost centres                                                                                                                                    | not planned                                                                                          |
| RCP-18 | Mark "service from abroad (§ 13b)" on the receipt: calculate the tax, assign the period, overview per period, deadlines in the work list        | partly built: calculation on the receipt and the per-period list through the API; no separate screen |
| RCP-19 | Due date, service period, "recurring" and private share on the receipt; mandatory fields per category (entertainment, gift, trip)               | built                                                                                                |
| RCP-20 | Create a self-made receipt (missing receipt, daily allowance, trips, meals)                                                                     | built                                                                                                |

## 9. Bank and payment accounts (`banking`)

| ID     | Feature                                                                                                                       | Status                                                                       |
| ------ | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| BNK-01 | Payment accounts: bank account (CSV), cash box, "paid privately"; tabs per account + "all"                                    | built                                                                        |
| BNK-02 | **CSV import** by upload: preview (new / already there / faulty), then take over; overlapping exports create no duplicates    | built                                                                        |
| BNK-03 | Import history: file, time, number of lines; the original file stays stored                                                   | built                                                                        |
| BNK-04 | Transaction list: status, name / reference, booking day, amount (green/red), open, links, actions; filter, search, pagination | built                                                                        |
| BNK-05 | Balance: opening balance + movements; a field "balance according to the bank" for reconciliation                              | built                                                                        |
| BNK-06 | Record a movement by hand (cash box, private account, correction)                                                             | built                                                                        |
| BNK-07 | Show foreign-currency details and the kind of movement                                                                        | built                                                                        |
| BNK-08 | Further banks through import profiles or a free column mapping                                                                | built (profile for one bank's CSV, a column mapping for the CSV of any bank) |
| BNK-09 | CAMT.053 / MT940 import                                                                                                       | partly built: CAMT.053 (versions .02, .04, .08); no MT940                    |
| BNK-10 | Direct bank retrieval (FinTS or a bank API)                                                                                   | planned                                                                      |
| BNK-11 | Initiate transfers                                                                                                            | not planned                                                                  |

## 10. Allocation (`allocation`)

| ID     | Feature                                                                                                                                                                | Status                           |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| ALC-01 | **Allocation workbench**: open transactions on the left, suggestions and search on the right, fully operable by keyboard                                               | built                            |
| ALC-02 | Suggestions with a score and a reason: amount, invoice number in the reference (tolerant of "RE 677", "RE -678", "RE.681"), IBAN / name, date, foreign-currency amount | built                            |
| ALC-03 | One payment ↔ several documents; several payments ↔ one document; partial amounts editable                                                                             | built                            |
| ALC-04 | Write off a difference (for example 39.90 against 39.99) with a reason                                                                                                 | built                            |
| ALC-05 | **Book directly without a receipt**: private deposit, private withdrawal, cashback, transfer between own accounts                                                      | built                            |
| ALC-06 | Reverse an allocation (stays traceable in the log)                                                                                                                     | built                            |
| ALC-07 | "Allocate automatically": sure matches are collected and confirmed with one click                                                                                      | built                            |
| ALC-08 | Rules: "partner / IBAN / text contains … → category / contact / private"; save a manual allocation as a rule with one click                                            | built                            |
| ALC-09 | Lists "payments without a receipt" and "receipts without a payment" with a period filter                                                                               | built                            |
| ALC-10 | Link refunds to the original receipt (a card refund lowers the expense)                                                                                                | built                            |
| ALC-11 | Drag a receipt onto a transaction                                                                                                                                      | planned                          |
| ALC-12 | AI judges hard cases and suggests categories; one click confirms the suggestion (receipt ↔ payment ↔ category)                                                         | built (switchable per workspace) |

## 11. E-mail delivery (`delivery`, `inbox`)

| ID      | Feature                                                                                                                           | Status  |
| ------- | --------------------------------------------------------------------------------------------------------------------------------- | ------- |
| MAIL-01 | Own mailbox: SMTP for sending, IMAP for filing into "Sent"; connection test                                                       | built   |
| MAIL-02 | Send dialog: recipient (from the contact), CC / BCC, subject, text from a template with placeholders, PDF attachment, preview     | built   |
| MAIL-03 | Mail templates per document type (invoice, correction, reminder)                                                                  | built   |
| MAIL-04 | Delivery log on the document: when, to whom, status; failures visible, send again                                                 | built   |
| MAIL-05 | Automatic sending for recurring invoices (stage "finalize and send")                                                              | built   |
| MAIL-06 | Copy to myself (BCC) as a setting                                                                                                 | built   |
| MAIL-07 | Sign-in by OAuth (Microsoft 365, Google)                                                                                          | planned |
| MAIL-08 | Connect an inbox (IMAP, read only, one or more folders): attachments with invoices are recognized and handed to the receipt inbox | built   |

## 12. EÜR and reports (`reports`)

| ID     | Feature                                                                                                    | Status                                           |
| ------ | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| RPT-01 | EÜR by the official lines (line, code, amount), groups expandable; period year / quarter / month           | built                                            |
| RPT-02 | Drill-down: line → categories → single bookings → receipt                                                  | built                                            |
| RPT-03 | Withdrawals and deposits (lines 106/107)                                                                   | built                                            |
| RPT-04 | EÜR as a PDF                                                                                               | built                                            |
| RPT-05 | **ELSTER transfer aid**: values in form order with copy buttons and control sums                           | built                                            |
| RPT-06 | Year-end check: payments without a receipt, drafts, open suggestions, payments around the turn of the year | built                                            |
| RPT-07 | Close the year: freeze the state, lock later changes in that year                                          | built                                            |
| RPT-08 | Reports: income / expenses by category, customer, month; open items                                        | planned                                          |
| RPT-09 | Trial balance, chart of accounts SKR03/04, double-entry bookkeeping                                        | not planned                                      |
| RPT-10 | VAT pre-return                                                                                             | not planned (only needed under regular taxation) |
| RPT-11 | Total turnover for the small-business limits, calculated and shown separately from the EÜR income          | built                                            |
| RPT-12 | Apply the turn-of-the-year rule (ten-day rule) automatically, candidates in the year-end check             | built                                            |
| RPT-13 | Deadlines (EÜR, pre-return) with the working-day rule in the work list                                     | built                                            |
| RPT-14 | DATEV export (booking batch) over ledger accounts per category                                             | planned                                          |

## 13. Settings (`settings`)

| ID     | Feature                                                                                                                                         | Status                                                                                               |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| SET-01 | Company: logo, name, addition, owner, legal form, address, phone, e-mail, website                                                               | built                                                                                                |
| SET-02 | Tax: tax number, VAT ID, kind of taxation (small business / regular – the latter prepared, not active)                                          | built                                                                                                |
| SET-03 | Bank details for the invoice footer; own private IBANs (to recognize deposits / withdrawals)                                                    | built                                                                                                |
| SET-04 | Number ranges: format with variables (`%NUMBER`, `%YYYY`, `%YY`, `%MM`, `%DD`), next number, live preview; the number can only be raised        | built                                                                                                |
| SET-05 | Text templates: header / footer texts and mail texts with placeholders, one default per document type                                           | built                                                                                                |
| SET-06 | Letterhead: logo position, accent colour, font, footer columns, fold marks; preview                                                             | built                                                                                                |
| SET-07 | Default payment term, default unit, default texts                                                                                               | built                                                                                                |
| SET-08 | Categories: favourites, own categories, assignment to the EÜR line                                                                              | built                                                                                                |
| SET-09 | Mail account (see MAIL-01)                                                                                                                      | built                                                                                                |
| SET-10 | Profile and security: name, password, two-factor authentication, sessions                                                                       | built                                                                                                |
| SET-11 | Change log of the settings                                                                                                                      | built                                                                                                |
| SET-12 | Data export: everything as a ZIP (data as CSV / JSON + all PDFs and receipts, with a manifest and SHA-256); export for the tax adviser per year | built                                                                                                |
| SET-13 | Backup status: last backup, last restore test                                                                                                   | planned (backups and checks run, see [operations.md](operations.md); the app does not show them yet) |
| SET-14 | Payment methods                                                                                                                                 | planned                                                                                              |
| SET-15 | Auditor export in the Z3 format                                                                                                                 | planned                                                                                              |
| SET-16 | Tax status as a time series (small business / regular taxation, founding year, kind of income, waiver) with its history                         | built                                                                                                |

## 14. Taking over data from another program (`migration`)

| ID     | Feature                                                                                                              | Status                                                                  |
| ------ | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| MIG-01 | Take over contacts from a CSV export (including customer numbers): column mapping, dry run, a re-run creates nothing | built                                                                   |
| MIG-02 | Take over products from a CSV export                                                                                 | built                                                                   |
| MIG-03 | Create recurring invoices anew with a correct next date                                                              | partly built: created by hand in the app with any start date; no import |
| MIG-04 | Take over open invoices as unchangeable old documents (PDF + core data) so that payments can be allocated            | built                                                                   |
| MIG-05 | Set the number ranges to the current state (invoice, credit note, contact, product)                                  | built                                                                   |
| MIG-06 | Take over the bookings of the running year                                                                           | planned                                                                 |

---

## Further built features without an ID of their own

These exist in the code and are described by business rules (`R-…`) or by their module; they were
added after the numbering above.

| Feature                                                                                                                                                 | Status |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| GiroCode (EPC QR code) on invoices, from the same snapshot the PDF prints (`R-PAY-01`)                                                                  | built  |
| Statement coverage of bank accounts: which days an import covers, where a stretch is missing, "no movements in this period" confirmations (`R-BANK-07`) | built  |
| Tax reserve: target from the year's profit and the chosen rate, what was paid, the prepayment dates (`R-RES-01`)                                        | built  |
| Brief by mail per person, weekly or monthly (what is due, what is open), sent once per person and period                                                | built  |
| Offers with their own number range and PDF (see INV-23)                                                                                                 | built  |
| Webhooks with signed deliveries, pause / resume, secret rotation and a delivery log (see PLT-11)                                                        | built  |
| Search index and activity timeline written from events (see PLT-04, PLT-06)                                                                             | built  |

## Not planned

Deliberately left out; the architecture does not prepare for them.

| ID     | Feature                                                 |
| ------ | ------------------------------------------------------- |
| PRD-06 | Stock and reorder level                                 |
| RCP-17 | Cost centres                                            |
| BNK-11 | Initiating transfers                                    |
| RPT-09 | Trial balance, SKR03/04 chart of accounts, double entry |
| RPT-10 | VAT pre-return (only relevant under regular taxation)   |

## Later modules

The architecture leaves room for them ([architecture.md](architecture.md)); they are not part of
the list above unless a row says otherwise.

| Module         | Content                                                                          |
| -------------- | -------------------------------------------------------------------------------- |
| `crm` / leads  | prospects, pipeline, activities, sources, form / webhook intake, offer → invoice |
| `time`         | time tracking → invoice items                                                    |
| `integrations` | bank retrieval                                                                   |

## Screens

Screen IDs (`SCR-…`) appear in comments and test names of the web app. A screen is a page, a
dialog, a sheet or a building block of the UI library; the route is where it lives in the app.

| ID     | Screen                                                        | Route / place                                                                                       |
| ------ | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| SCR-01 | App shell: sidebar, page header, user area                    | every page behind the sign-in                                                                       |
| SCR-02 | Sign-in, two-factor, set up two-factor, recovery codes        | `/sign-in`, `/sign-in/code`, `/sign-in/recovery`, `/two-factor`                                     |
| SCR-03 | Command palette / search                                      | overlay, ⌘K                                                                                         |
| SCR-04 | Work list "To do"                                             | `/work`                                                                                             |
| SCR-05 | Reset password (request, new password, expired link)          | `/forgot-password`, `/reset-password`                                                               |
| SCR-06 | Accept an invitation: account, password, two-factor           | `/invitation`                                                                                       |
| SCR-10 | Overview                                                      | `/`                                                                                                 |
| SCR-20 | Invoice list                                                  | `/invoices`                                                                                         |
| SCR-21 | Invoice editor with live PDF                                  | `/invoices/new`, `/invoices/$invoiceId/edit`                                                        |
| SCR-22 | Check dialog "Finalize"                                       | dialog in the editor                                                                                |
| SCR-23 | Invoice detail                                                | `/invoices/$invoiceId`                                                                              |
| SCR-24 | Send dialog (e-mail)                                          | dialog on invoices, offers and dunning letters                                                      |
| SCR-25 | Cancel / create a correction                                  | dialog on the invoice, `/corrections/$correctionId`                                                 |
| SCR-26 | Recurring invoices: list                                      | `/recurring`                                                                                        |
| SCR-27 | Recurring invoice: detail with date preview and automation    | `/recurring/$templateId`, `/recurring/$templateId/edit`                                             |
| SCR-28 | Document template: invoice and correction as a PDF            | `packages/pdf` (no route)                                                                           |
| SCR-29 | Corrections: list and detail                                  | `/corrections`, `/corrections/$correctionId`                                                        |
| SCR-30 | Receipt list with an upload zone                              | `/receipts`                                                                                         |
| SCR-31 | Receipt editor: preview + form                                | `/receipts/new`, `/receipts/$receiptId`                                                             |
| SCR-32 | Category picker                                               | building block of the UI                                                                            |
| SCR-33 | Create a self-made receipt                                    | sheet on `/receipts`                                                                                |
| SCR-34 | Create a fixed asset and the asset register                   | `/assets`, `/assets/new`, `/assets/$assetId`                                                        |
| SCR-40 | Accounts and movements                                        | `/bank`                                                                                             |
| SCR-41 | CSV import: upload → preview → result                         | `/bank/import`, `/bank/imports`                                                                     |
| SCR-42 | Allocation workbench                                          | `/allocation`                                                                                       |
| SCR-43 | Book directly / create a rule                                 | dialogs on `/allocation`, `/allocation/rules`                                                       |
| SCR-44 | Manual movement                                               | sheet on `/bank` (`/bank/record`)                                                                   |
| SCR-45 | Create a payment account, balance according to the bank       | sheet on `/bank`                                                                                    |
| SCR-50 | EÜR with drill-down                                           | `/reports/euer`                                                                                     |
| SCR-51 | ELSTER transfer aid                                           | `/reports/elster`                                                                                   |
| SCR-52 | Year-end check and "close the year"                           | `/reports/year-end`                                                                                 |
| SCR-53 | VAT on services from abroad (§ 13b) per period with deadlines | not built as a screen; the data is on the receipt and in the API (`/api/v1/reports/reverse-charge`) |
| SCR-60 | Contact list                                                  | `/contacts`                                                                                         |
| SCR-61 | Contact detail                                                | `/contacts/$contactId`                                                                              |
| SCR-62 | Create / edit a contact                                       | sheet on `/contacts` (`/contacts/new`)                                                              |
| SCR-63 | Products: list and edit                                       | `/products`, sheet (`/products/new`)                                                                |
| SCR-70 | Company and tax                                               | `/settings/company`                                                                                 |
| SCR-71 | Number ranges                                                 | `/settings/number-sequences`                                                                        |
| SCR-72 | Text templates                                                | `/settings/text-templates`                                                                          |
| SCR-73 | Letterhead with preview                                       | `/settings/layout`                                                                                  |
| SCR-74 | Mail account with a connection test                           | `/settings/mail`                                                                                    |
| SCR-75 | Profile and security                                          | `/account`                                                                                          |
| SCR-76 | Categories                                                    | `/settings/categories`                                                                              |
| SCR-77 | Export                                                        | `/settings/export`                                                                                  |
| SCR-78 | Members and invitations                                       | `/settings/members`                                                                                 |
| SCR-79 | Tax status as a time series                                   | `/settings/tax-status`                                                                              |
| SCR-80 | Instance administration: workspaces, users, backup            | not built as a screen; the instance API exists                                                      |
