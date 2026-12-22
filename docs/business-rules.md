# Business rules

The rules by which BillJack calculates and blocks. Every rule has an ID (`R-…`) that code, tests
and error messages refer to. The logic lives mostly in `packages/domain` (pure functions, fast unit
tests) and in the services of the API modules; each rule below names the places where it is
implemented, as far as they could be located in the code. **A test carries the rule ID in its
name** (`it('R-RE-03: …')`); search the repository for the ID to find the tests.

> **Not tax advice.** This is a technical description of what the software does, not tax or legal
> advice. Statements about German tax law carry their legal reference (paragraph); verify them
> against the current law or with a tax adviser before relying on them. Points marked ⚖️ are not
> conclusively established: the software uses a cautious default that can be changed and shows a
> hint in the app. Rules that describe something **planned** or only partly built say so under
> "Open points" at the end.

Section numbers are stable: source code refers to them (for example "docs/business-rules.md §11").
German terms stay where they are the legal or form term (Kleinunternehmer, Leistungsdatum, EÜR,
GWG, Vorsteuer).

---

## 1. Money and rounding

- **R-GELD-01** Amounts are whole cents. Calculation uses integers; input is parsed from a
  decimal string. _Implemented in:_ `packages/domain/src/money/money.ts`.
- **R-GELD-02** Line amount = `quantity × unit price`, rounded to the cent (commercial rounding),
  then the line discount. _Implemented in:_ `packages/domain/src/invoice/calculate.ts`.
- **R-GELD-03** Total = sum of the rounded line amounts − total discount. Nothing is ever
  back-calculated from a total. _Implemented in:_ `packages/domain/src/invoice/calculate.ts`,
  `packages/domain/src/correction/calculate.ts`.
- **R-GELD-04** Display is always `de-DE` (`1.234,56 €`) with tabular figures. _Implemented in:_
  `apps/web/src/ui/format/format.ts`, `packages/pdf/src/format.ts`.

## 2. Tax status and small business (§ 19 UStG)

The tax status is not a switch but a **time series** (`tax_status_periods`, valid from). Every
rule asks "status at a date".

- **R-KU-01** In the status `small_business` there is no VAT: net = gross, tax code `KU19`, tax
  amount 0. The tax fields are hidden in the UI but stored per item (tax code, net, tax, gross),
  so a later change needs no rebuilding of old data. _Implemented in:_
  `packages/domain/src/invoice/calculate.ts`.
- **R-KU-02** Every invoice and correction in the status `small_business` carries a note about the
  exemption. Default: "Steuerfreie Leistung nach § 19 Abs. 1 UStG (Kleinunternehmerregelung)."
  The text can be maintained, must not be empty and must contain "§ 19" or "Kleinunternehmer".
  _(§ 34a Satz 1 Nr. 5 UStDV)_ _Implemented in:_ `packages/domain/src/invoice/check.ts`,
  `packages/domain/src/correction/document.ts`.
- **R-KU-03** The status at the service date applies (for a period: its end). It is copied into
  the document when it is finalized; a later change does not alter old documents. _Implemented
  in:_ `apps/api/src/modules/invoices/check.ts`, `apps/api/src/modules/settings/tax-status/`.
- **R-KU-04** Turnover-limit guard based on the **total turnover** (R-KU-06): previous year >
  EUR 25,000 → standard taxation in the current year. Current year > EUR 100,000 (in the founding
  year > EUR 25,000) → standard taxation **from the turnover with whose receipt the limit is
  exceeded**. Warning levels at 80 % and 95 %; the projection from active recurring invoices is
  only a forecast. _(§ 19 Abs. 1, 2 UStG)_ _Implemented in:_
  `packages/domain/src/invoice/threshold.ts`, `packages/domain/src/tax-status/guard.ts`.
- **R-KU-05** Incoming e-invoices are accepted and kept unchanged in their original format
  (ZUGFeRD PDF or XML); the structured part is authoritative. Issuing e-invoices is voluntary for
  small businesses; PDF remains permitted. _Implemented in:_
  `packages/domain/src/e-invoice/read/file.ts`, `apps/api/src/modules/receipts/files.ts`.
- **R-KU-06** **Total turnover** = sum of the payments received in the calendar year (including
  advance payments) on invoices that are taxable in Germany (`taxable_domestic`). Not included:
  services to businesses abroad (R-KU-10), sales of fixed assets, interest, cashback, refunds,
  deposits. The total turnover is therefore **not** equal to the EÜR line for operating income.
  _(§ 19 Abs. 2 UStG)_ _Implemented in:_ `apps/api/src/modules/invoices/turnover.ts`,
  `apps/api/src/modules/reports/`.
- **R-KU-07** **Limit warning when finalizing:** if total turnover + open receivables + this
  invoice would exceed the limit within the year, finalizing requires an explicit confirmation
  with an explanatory text. If a payment crosses the limit, the status `small_business` ends with
  that receipt (a new entry in `tax_status_periods`) and a work-list entry appears. One figure in
  one place is used: turnover received in the year (as the EÜR page shows it) + all open domestic
  receivables + this invoice. If the previous year's total turnover was above EUR 25,000,
  finalizing also requires a confirmation. The founding year is only the calendar year in which
  the status began. _Implemented in:_ `apps/api/src/modules/invoices/check.ts`,
  `apps/api/src/modules/invoices/turnover.ts`, `packages/domain/src/invoice/threshold.ts`.
- **R-KU-08** **No tax shown:** in the status `small_business` tax rate and tax amount are
  technically excluded from the document. Free texts that look like a tax statement ("plus 19 %
  VAT", "incl. VAT") block finalizing. _(otherwise tax is owed under § 14c UStG)_ _Implemented in:_
  `packages/domain/src/invoice/tax-statements.ts`, `packages/domain/src/invoice/check.ts`.
- **R-KU-09** **Tax owed on purchases from abroad (§ 13b UStG):** small businesses also owe VAT
  when they obtain services (software, hosting, advertising) from foreign suppliers without
  German VAT shown. Such receipts get the flag `reverse_charge`. BillJack computes the base and
  19 % tax, assigns the pre-return period (a calendar quarter, ⚖️), shows the sums per period and
  creates work-list entries for the pre-return (due on the 10th after the period) and the annual
  VAT return. No input-tax deduction. The submission to ELSTER is done by the user. If the foreign
  supplier shows German VAT, § 13b does not apply – the gross amount is the expense.
  _(§ 13b Abs. 1, 2, 5, § 18 Abs. 4a UStG)_ **Period:** third country – invoice date, at the
  latest the end of the month after the service; EU – service period. If one date is missing, the
  other is assumed and the assumption is noted on the receipt. **Foreign currency:** the base in
  EUR is entered by the user (monthly average rate of the Federal Ministry of Finance for the
  service month); without it the value counts as "provisional (estimated rate)". Cancelled
  receipts of a quarter are named separately in the overview – a pre-return already filed may
  have to be corrected. _Implemented in:_ `packages/domain/src/receipt/reverse-charge.ts`,
  `apps/api/src/modules/receipts/finalize.ts`, `apps/api/src/modules/reports/service.ts`.
- **R-KU-10** **Place of supply of outgoing invoices:** proposed from the contact – domestic or a
  private person → taxable in Germany; a business in the EU (with VAT ID) or in a third country
  → not taxable in Germany. Non-taxable income counts as operating income in the EÜR and
  additionally in the "of which" value (R-EUR-03), but not in the total turnover. An additional
  note on the document is a default ⚖️. _(§ 3a Abs. 2 UStG)_ _Implemented in:_
  `packages/domain/src/invoice/place-of-supply.ts`, `packages/domain/src/euer/calc/calculate.ts`.
- **R-KU-11** **Waiver** of the small-business rule is stored with the year and blocks the return
  for five calendar years. _(§ 19 Abs. 3 UStG)_ _Implemented in:_ the column
  `tax_status_periods.waiver_year` only – see "Open points".
- **R-KU-12** The type of income (trade or freelance) is asked during setup and stored with its
  validity; it controls details of the EÜR and hints about trade tax. No default – a mandatory
  question with a hint to the tax registration questionnaire. ⚖️ _Implemented in:_
  `apps/api/src/modules/settings/company/service.ts`, `packages/domain/src/company/requirements.ts`.

## 3. Number ranges

- **R-NUM-01** A number is assigned **only when finalizing**, in the same database transaction,
  with a row lock on the number range. Drafts have no number. _Implemented in:_
  `apps/api/src/kernel/numbering/numbering.ts`, `apps/api/src/modules/invoices/service.ts`.
- **R-NUM-02** Numbers are consecutive and, in BillJack, gap-free (a rule of its own for
  completeness; the law requires uniqueness). If finalizing fails, the number is not used up.
  Cancelled documents keep their number; numbers are never reused. _Implemented in:_
  `apps/api/src/kernel/numbering/numbering.ts`, `apps/api/src/modules/invoices/finalize.ts`.
- **R-NUM-03** Format with variables `%NUMBER` (mandatory), `%YYYY`, `%YY`, `%MM`, `%M`, `%DD`,
  `%D`. The counter is not reset automatically at the turn of the year. The date variables follow
  the date of the document (invoice, correction or offer date), not the day of finalizing. If the
  format yields a number that already exists (for example from taken-over old invoices), it is
  skipped. _Implemented in:_ `packages/domain/src/numbering/format.ts`,
  `apps/api/src/kernel/numbering/numbering.ts`.
- **R-NUM-04** "Next number" may only be raised, never set to an already issued value.
  _Implemented in:_ `apps/api/src/kernel/numbering/numbering.ts`,
  `apps/api/src/modules/settings/numbering/service.ts`.
- **R-NUM-05** Start values on takeover. Defaults of a new workspace (`DEFAULT_NUMBER_SEQUENCES`
  in `packages/contracts/src/kernel/numbering.ts`): invoice `RE-%NUMBER` from 1001, correction
  `RK-%NUMBER`, contact `K-%NUMBER`, product `P-%NUMBER`, offer `AN-%NUMBER`, each from 1001. The
  start value can be set freely (also below the default) as long as the range has not issued a
  number (`issued_count = 0`); afterwards R-NUM-04 applies. _Implemented in:_
  `apps/api/src/kernel/numbering/numbering.ts`, `apps/api/src/modules/migration/numbers.ts`.

## 4. Invoice: life cycle

```
            finalize                   payment (partial)             payment (rest)
 Draft ─────────────────► Open ───────────────────► Partially paid ──────────────► Paid
    │                       │                              │                          │
 discard                    └──────── cancellation / correction of the full rest ──────┘
                                                     ▼
                                                 Cancelled
```

- **R-RE-01** Draft: freely editable, can be discarded, counts nowhere. _Implemented in:_
  `apps/api/src/modules/invoices/service.ts`.
- **R-RE-02** Finalizing checks the mandatory details: company profile with name, address and tax
  number or VAT ID; name and address of the recipient; invoice date; service date or period; at
  least one item with name, quantity and price; the note of R-KU-02; no tax statements in texts
  (R-KU-08); for a place of supply outside Germany: the customer's country and – for businesses in
  the EU – their VAT ID. _(§ 34a UStDV)_ _Implemented in:_ `packages/domain/src/invoice/check.ts`,
  `packages/domain/src/company/requirements.ts`.
- **R-RE-03** When finalizing: assign the number → resolve placeholders → store snapshots of
  issuer and recipient → create the PDF → store file and SHA-256 → status `Open`. All or nothing.
  _Implemented in:_ `apps/api/src/modules/invoices/finalize.ts`.
- **R-RE-04** A finalized invoice is never changed. Mistakes are fixed by cancellation and a new
  invoice, or by a correction. _Implemented in:_ `apps/api/src/modules/invoices/finalize.ts`,
  `apps/api/src/modules/invoices/repo.ts`; the database trigger of migration `0009`.
- **R-RE-05** What is shown, downloaded and sent is always the stored PDF. _Implemented in:_
  `apps/api/src/modules/invoices/pdf.ts`, `apps/api/src/modules/delivery/deliver.ts`.
- **R-RE-06** Due date = invoice date + payment term in days. "Overdue" is derived (open amount >
  0 and due date passed). _Implemented in:_ `packages/domain/src/invoice/dates.ts`.
- **R-RE-07** Open amount = gross − payments − corrections − written-off differences. At 0 →
  `Paid`; between 0 and gross → `Partially paid`. _Implemented in:_
  `packages/domain/src/correction/effect.ts`, `packages/domain/src/invoice/dates.ts`,
  `packages/domain/src/receipt/status.ts`.
- **R-RE-08** The invoice date must not be earlier than the date of the last finalized invoice
  (a warning that can be overridden with a reason). _Implemented in:_
  `packages/domain/src/invoice/check.ts`.
- **R-RE-09** "Sent" is not a status but a property (`first_sent_at` + the sent-mail log).
  _Implemented in:_ `apps/api/src/modules/delivery/deliver.ts`.
- **R-RE-10** Sending by hand always goes through the send dialog with a preview of the mail.
  "Finalize" never sends by itself; the dialog opens afterwards. _Implemented in:_
  `apps/api/src/modules/delivery/messages.ts`, `apps/web/src/modules/delivery/SendDocumentDialog.tsx`.

## 5. Cancellation and credit note

Naming: what is colloquially called "Gutschrift" is legally an **invoice correction**
(Rechnungskorrektur). In the UI the function is "Korrektur / Gutschrift"; on the document it says
"Rechnungskorrektur" or "Stornorechnung" – never "Gutschrift" (that term is reserved for
settlement by the recipient of the service, § 14 Abs. 2 UStG).

- **R-KOR-01** Every correction refers to exactly one finalized original invoice and names its
  number and date; it contains all mandatory details of an invoice itself (R-RE-02).
  _(§ 31 Abs. 5 UStDV)_ A taken-over legacy invoice is cancelled as a whole (one collective line
  over the gross amount); the recipient is its contact with today's address – if it has no
  contact, the cancellation names the contact the request gives. _Implemented in:_
  `apps/api/src/modules/invoices/corrections.ts`, `packages/domain/src/correction/check.ts`.
- **R-KOR-02** Corrections have a number range of their own, are finalized and are immutable
  afterwards like invoices. _Implemented in:_ `apps/api/src/modules/invoices/corrections.ts`.
- **R-KOR-03** **Cancellation** = a correction over all items of the original with the opposite
  sign. The original becomes `Cancelled`. _Implemented in:_
  `packages/domain/src/correction/calculate.ts`, `packages/domain/src/correction/effect.ts`.
- **R-KOR-04** **Partial correction** = freely chosen items/amounts with a reason. The sum of all
  corrections must not exceed the invoice amount. _Implemented in:_
  `packages/domain/src/correction/check.ts`, `apps/api/src/modules/invoices/corrections.ts`.
- **R-KOR-05** Effect on the open amount: the open amount of the original is reduced first. If it
  was already (partly) paid and an overpayment arises, a negative open amount stays on the
  correction = **refund due**. The money transferred back is allocated to the correction.
  _Implemented in:_ `apps/api/src/modules/invoices/corrections.ts`,
  `apps/api/src/modules/allocation/documents.ts`.
- **R-KOR-06** EÜR effect arises only from money flow: a correction of an unpaid invoice does not
  change the EÜR; a refund reduces income in the year of payment. _Implemented in:_
  `apps/api/src/modules/credit-notes/public.ts`.
- **R-KOR-07** A cancelled invoice cannot be cancelled again; the cancellation number is shown on
  both documents. _Implemented in:_ `apps/api/src/modules/invoices/corrections.ts`.

## 6. Recurring invoices

- **R-ABO-01** Next run = start date + k × interval. Monthly intervals keep the day of the start
  date; if the day does not exist in the target month (for example the 31st), the last day of the
  month applies. _Implemented in:_ `packages/domain/src/recurrence/schedule.ts`.
- **R-ABO-02** Service period by the template's rule. Default `calendar_month`: the calendar
  month of the run day (run on 7 July → 1–31 July). Selectable: `run_to_next` (from the run day
  to the day before the next run), `previous_month`, `none`. _Implemented in:_
  `packages/domain/src/recurrence/schedule.ts`, `apps/api/src/modules/recurring/templates.ts`.
- **R-ABO-03** Automation levels: `remind` (appears under "ready to create") · `draft` ·
  `finalize` · `finalize_and_send`. The default is `draft`; `finalize_and_send` is never the
  default and must be chosen deliberately per template. _Implemented in:_
  `apps/api/src/modules/recurring/runner.ts`, `apps/api/src/modules/recurring/mail.ts`.
- **R-ABO-04** Automatic sending requires a confirmed mail account, an invoice e-mail address at
  the contact and complete mandatory details. If something is missing, the invoice stays a draft
  and a work-list entry appears. _Implemented in:_ `apps/api/src/modules/recurring/mail.ts`,
  `apps/api/src/modules/recurring/runner.ts`.
- **R-ABO-05** A period is never billed twice (`UNIQUE(template_id, period_start)`). This also
  holds after pausing, changing the start date and "create now": the next run lies behind the last
  billed service period; a period already billed is skipped and reported as a hint (additional
  lock in the database). _Implemented in:_ `apps/api/src/modules/recurring/runner.ts`,
  `apps/api/src/modules/recurring/templates.ts`.
- **R-ABO-06** Missed runs (server off) are caught up. Invoice date = the day of actual creation,
  service period = the scheduled one. Every caught-up run appears in the work list. _Implemented
  in:_ `apps/api/src/modules/recurring/jobs.ts`, `apps/api/src/modules/recurring/runner.ts`.
- **R-ABO-07** The created invoice is a normal invoice; later changes of the template affect only
  future runs. _Implemented in:_ `apps/api/src/modules/recurring/templates.ts`.
- **R-ABO-08** After the end date the template switches to `ended`. _Implemented in:_
  `apps/api/src/modules/recurring/runner.ts`; the database trigger of migration `0019`.

## 7. Receipts

- **R-BEL-01** A receipt is either an expense or (other) income and has at least one item with a
  category and an amount. Sum of the items = receipt amount. _Implemented in:_
  `packages/domain/src/receipt/amounts.ts`, `packages/domain/src/receipt/check.ts`.
- **R-BEL-02** The original file is stored unchanged (SHA-256). The same file a second time →
  a warning with a link to the existing receipt. _Implemented in:_
  `apps/api/src/modules/receipts/files.ts`.
- **R-BEL-03** Draft → finalize. Afterwards immutable; a mistake → cancel the receipt and enter it
  again (the file stays linked). If a cash or privately paid receipt is cancelled, BillJack
  reverses the payment with a counter-movement on the day of cancellation on the same account
  (both lines neutral); if a lock prevents that (closed year, cash balance), the line stays open
  and the case appears in the work list. _Implemented in:_
  `apps/api/src/modules/receipts/cancel.ts`, `apps/api/src/modules/receipts/finalize.ts`,
  `apps/api/src/modules/allocation/receipt-payment.ts`.
- **R-BEL-04** Without input-tax deduction (small business) the gross amount is the expense. The
  tax shown on the receipt is stored as information anyway (not deductible). _Implemented in:_
  `apps/api/src/modules/receipts/service.ts`, `packages/domain/src/euer/calc/calculate.ts`.
- **R-BEL-05** Foreign currency: the receipt carries the original amount and currency. What is
  booked is the EUR amount of the allocated payment; rate and rate source are stored. For § 13b
  (R-KU-09) the monthly average rate of the Federal Ministry of Finance for the service month
  applies. If the user confirms "paid in full" during allocation, the receipt takes the EUR
  amount of the payment (also above the estimate), rate source `payment`; if the payment is
  released, the estimate applies again. _Implemented in:_
  `packages/domain/src/receipt/exchange-rate.ts`, `apps/api/src/modules/receipts/finalize.ts`,
  `apps/api/src/modules/allocation/allocate.ts`.
- **R-BEL-06** Payment method "cash" or "paid privately" automatically creates a movement on the
  account "cash" or "paid privately" with the stated payment date when finalizing, and allocates
  it. _Implemented in:_ `apps/api/src/modules/allocation/receipt-payment.ts`.
- **R-BEL-07** Business expenses paid from private funds count as an expense **and** as a deposit
  at the time of payment. _Implemented in:_ `apps/api/src/modules/allocation/ledger.ts`,
  `packages/domain/src/euer/calc/calculate.ts`.
- **R-BEL-08** Acquisitions: the limits apply to the amount **without VAT**, even without input-tax
  deduction; the booking is gross. Up to EUR 250 → work tool (immediate expense); above EUR 250 up
  to EUR 800 → low-value asset (GWG; immediate expense, with an entry in the register); above EUR
  800 → fixed asset with depreciation (section 13). Computer hardware and software: a fixed asset
  with a useful life of 1 year as a suggestion. BillJack detects the limit on entry and guides to
  the right entry. If VAT is shown it is deducted; otherwise gross ÷ 1.19 applies. The immediate
  deduction as GWG is checked when the asset is created: rejected above EUR 800 net; without VAT
  shown between EUR 800 and EUR 952 gross only with explicit confirmation. _Implemented in:_
  `packages/domain/src/assets/classify.ts`, `apps/api/src/modules/assets/service.ts`.
- **R-BEL-09** Receipts carry the service date or period, the due date and the property
  "regularly recurring" (preset from the category or template) – the basis for R-EUR-06.
  _Implemented in:_ `packages/domain/src/receipt/check.ts`,
  `packages/domain/src/matching/ten-day-rule.ts`.
- **R-BEL-10** Items can carry a private share in percent (preset from the category; for private
  contracts without a preset ⚖️). The private share is not a business expense (R-EUR-09).
  _Implemented in:_ `apps/api/src/modules/receipts/service.ts`,
  `packages/domain/src/euer/calc/calculate.ts`.

## 8. Bank import

- **R-BANK-01** Import profile N26: UTF-8, comma, ISO date, point as decimal separator, 11
  columns. A different header → the import is rejected, nothing is taken over partially. For CSV
  files with a freely assigned column mapping: the debit/credit marker comes from a fixed, checked
  list (ignoring case and spaces); an unknown marker makes the row unreadable. An import that
  skipped unreadable rows does not cover its period without gaps and is marked accordingly.
  Statements in ISO 20022 camt.053 (XML) are read as well. _Implemented in:_
  `packages/domain/src/bank-import/` (`n26.ts`, `mapped-csv.ts`, `camt053.ts`),
  `apps/api/src/modules/banking/imports.ts`.
- **R-BANK-02** Fingerprint = SHA-256 over the 11 normalized column values. Identical rows within
  one file get a running number (`fingerprint_seq` 1, 2, …). _Implemented in:_
  `packages/domain/src/bank-import/fingerprint.ts`.
- **R-BANK-03** A row is created only if `(account, fingerprint, running number)` does not exist
  yet. Overlapping exports are therefore harmless. _Implemented in:_
  `apps/api/src/modules/banking/imports.ts`, `apps/api/src/modules/banking/repo.ts`.
- **R-BANK-04** Preview before taking over: number new / existing / faulty, period, sum; only
  after confirmation is anything written. _Implemented in:_
  `apps/api/src/modules/banking/imports.ts`.
- **R-BANK-05** Imported lines are immutable; the raw row and the source file stay stored.
  _Implemented in:_ `apps/api/src/modules/banking/imports.ts`,
  `apps/api/src/modules/banking/transactions.ts`; the database trigger of migration `0011`.
- **R-BANK-06** Account balance = opening balance + sum of all movements. The optional field
  "balance according to the bank on …" shows a difference as a warning. _Implemented in:_
  `packages/domain/src/bank-import/balance.ts`, `apps/api/src/modules/banking/accounts.ts`.
- **R-BANK-07** Coverage of statements: the periods of a bank account's imports are merged; a gap
  between them that is longer than the configured threshold (default 10 days) and was not
  confirmed ("no movements") is a gap. If the last covered day is further back than the second
  threshold (default 14 days), the import counts as stale. Gaps are hints, never locks. Accounts
  without a statement (cash, paid privately) are exempt. For camt.053 each statement of a file
  counts on its own: a file with January and March leaves the gap in February. _Implemented in:_
  `packages/domain/src/bank-import/coverage.ts`, `apps/api/src/modules/banking/coverage.ts`.

## 9. Allocation

- **R-ZUO-01** An allocation connects an amount of a movement with exactly one target: invoice,
  receipt or category (direct booking). _Implemented in:_
  `apps/api/src/modules/allocation/allocate.ts`; a `CHECK` in `allocations`.
- **R-ZUO-02** Sum of the allocations of a movement ≤ the movement's amount; the rest = open
  amount of the movement. _Implemented in:_ `apps/api/src/modules/allocation/allocate.ts`.
- **R-ZUO-03** Signs: incoming money settles invoices and income receipts; outgoing money settles
  expense receipts. The opposite cases are refunds (`kind = refund`). An automatic rule books a
  category only in its direction (an income category only to incoming money); by hand a refund is
  still possible. _Implemented in:_ `apps/api/src/modules/allocation/allocate.ts`,
  `packages/domain/src/matching/score.ts`.
- **R-ZUO-04** **Write off a difference:** the rest of an invoice up to a configurable petty
  limit (default EUR 1.00) can be written off with a reason (`kind = writeoff`, no movement).
  Written-off differences have no EÜR effect and do not count in the total turnover.
  _Implemented in:_ `apps/api/src/modules/allocation/allocate.ts`,
  `apps/api/src/modules/allocation/ledger.ts`.
- **R-ZUO-05** **Direct booking** without a receipt is only allowed for categories that allow it
  explicitly (private deposit, private withdrawal, cashback/interest, account fees per bank
  statement, transfer between own accounts, VAT payment and refund per assessment).
  _Implemented in:_ `apps/api/src/modules/allocation/allocate.ts`.
- **R-ZUO-06** "Release" creates a counter-entry; nothing is deleted. _Implemented in:_
  `apps/api/src/modules/allocation/allocate.ts`, `apps/api/src/modules/allocation/ledger.ts`.
- **R-ZUO-07** Every allocation carries `recognized_on` (default: booking day) – the date decides
  the EÜR year. A deviation arises only through R-EUR-06 or by hand with a mandatory reason.
  _Implemented in:_ `apps/api/src/modules/allocation/allocate.ts`.
- **R-ZUO-08** In a closed year there are no new or released allocations. _Implemented in:_
  `apps/api/src/modules/allocation/allocate.ts`, `apps/api/src/modules/allocation/ledger.ts`.
- **R-ZUO-09** Cash discount (Skonto): if the customer pays with an agreed deduction, the rest is
  closed as `kind = discount` (no movement, no EÜR effect – only what flowed is counted). A
  discount requires an unreleased payment on the invoice and is at most 10 % of the gross amount;
  everything else is a correction of the invoice or a write-off (R-ZUO-04). _Implemented in:_
  `apps/api/src/modules/allocation/allocate.ts`.

### Suggestion scoring (first, rule-based version)

| Signal                                                                               | Points |
| ------------------------------------------------------------------------------------ | ------ |
| Invoice number in the reference (tolerant: `RE 677`, `RE -678`, `RE.681`, `Re- 675`) | +50    |
| Amount = open amount of the document                                                 | +30    |
| Amount deviates by at most the petty limit                                           | +15    |
| IBAN of the movement = IBAN of the contact                                           | +20    |
| Name of the counterparty resembles the contact                                       | +10    |
| Original amount + currency = receipt amount in foreign currency                      | +30    |
| Receipt date at most 10 days before the booking day                                  | +10    |
| Sum of several open documents of the same contact = amount                           | +25    |
| A rule of the user matches                                                           | +40    |

≥ 80 points = "sure" (may be confirmed in bulk), 40–79 = "probable", below that only in search.
Something is **booked** automatically only if a rule with `auto_apply` explicitly allows it. Every
suggestion shows its signals as the reason. _Implemented in:_
`packages/domain/src/matching/score.ts`, `packages/domain/src/matching/suggest.ts`.

## 10. EÜR (cash-basis profit statement)

- **R-EUR-01** Basis is the inflow/outflow principle: what actually flowed in the period is
  counted (`allocations.recognized_on`). _(§ 11 EStG)_ _Implemented in:_
  `apps/api/src/modules/allocation/ledger.ts`, `apps/api/src/modules/reports/euer.ts`,
  `packages/domain/src/euer/calc/calculate.ts`.
- **R-EUR-02** Categories point to a **stable internal EÜR position** (`euer.ba.edv_laufend`). The
  schema `euer-schema/<year>.json` translates position → line, code, label, section, sum formula
  per tax year; the key is `(year, line)`. Reason: line numbers move from year to year and codes
  occur several times in the form. If the schema of a year is missing or not verified against the
  official form, "close year" is blocked; the display then uses the previous year's schema with a
  hint. _Implemented in:_ `packages/domain/src/euer/schema/`,
  `apps/api/src/modules/categories/start-categories.ts`, `apps/api/src/modules/reports/euer.ts`.
- **R-EUR-03** Income from own invoices → `euer.be.ku`. Income not taxable in Germany (R-KU-10),
  cashback and refunds from previous years count there as well and additionally as a memo item in
  `euer.be.ku_nicht_steuerbar` ("of which" value, not summed). Sale of fixed assets →
  `euer.be.anlagenabgang`. Receipts and direct bookings → the position of their category.
  _Implemented in:_ `packages/domain/src/euer/calc/calculate.ts`,
  `apps/api/src/modules/reports/euer.ts`, `apps/api/src/modules/assets/euer-source.ts`.
- **R-EUR-04** Sums by schema: operating income, operating expenses, profit/loss. Withdrawals and
  deposits are **always** shown (mandatory). _Implemented in:_
  `packages/domain/src/euer/calc/calculate.ts`, `packages/pdf/src/parts/euer.ts`.
- **R-EUR-05** Movements without allocation and categories with `neutral` do not flow in;
  unallocated movements of the year are shown as a warning at the EÜR. Ignoring a movement
  requires a reason (own transfer, duplicate of the bank, private, other with text). Ignored
  incoming money is no EÜR income and therefore stays visible as a warning of its own at the EÜR
  and in the work list (count and sum per open year). _Implemented in:_
  `apps/api/src/modules/banking/transactions.ts`, `apps/api/src/modules/allocation/work-items.ts`.
- **R-EUR-06** **Ten-day rule (mandatory):** regularly recurring payments that are **paid and
  due** between 22 December and 10 January and economically belong to the other year are
  attributed to that year. BillJack sets `recognized_on` automatically if the property "recurring",
  the due date and the service period are present (R-BEL-09); otherwise the payment appears as a
  candidate with a question in the year-end check. _(§ 11 Abs. 1 Satz 2, Abs. 2 Satz 2 EStG)_ The
  rule applies to expenses **and income**: receipts with the property "recurring" and invoices
  from a recurring template. The refund belonging to a correction is never moved. _Implemented
  in:_ `packages/domain/src/matching/ten-day-rule.ts`, `packages/domain/src/euer/calc/period.ts`,
  `apps/api/src/modules/allocation/allocate.ts`.
- **R-EUR-07** "Close year" stores a snapshot (values + PDF) and locks the year. A year can be
  closed only from 11 January of the following year – before that the window of the ten-day rule
  (R-EUR-06) is still open. Receipts of the year not yet paid are a hint, not an obstacle: they
  count in the year of payment. After closing, "submit Anlage EÜR" stays on the work list until
  the deadline (R-FRIST-01). _Implemented in:_ `apps/api/src/modules/reports/service.ts`,
  `packages/domain/src/euer/calc/period.ts`.
- **R-EUR-08** Acceptance test: with the invented bookings of a reference year (sums of an
  example year 2026) the same sums result for income, expenses, profit, withdrawals and deposits.
  Single expense lines may deviate where BillJack deliberately assigns a category differently
  (software and hosting: current IT costs instead of other expenses) – the test then checks the
  sum of both lines. In addition one case each for the "of which" value, GWG and the turn-of-year
  rule. _Test:_ `packages/domain/src/euer/calc/calculate.test.ts`.
- **R-EUR-09** The private share of an expense paid from the business account is a withdrawal,
  not a business expense. _Implemented in:_ `packages/domain/src/euer/calc/calculate.ts`.
- **R-EUR-10** Limited deductible expenses: entertainment (Bewirtung) 70 % deductible / 30 % not
  (mandatory fields occasion, participants, place); gifts up to EUR 50 per recipient and year
  deductible (mandatory field recipient). The mandatory fields hang on the category. _(§ 4 Abs. 5,
  7 EStG)_ A gift without a recipient is not deductible. _Implemented in:_
  `packages/domain/src/euer/calc/calculate.ts`, `packages/domain/src/receipt/check.ts`.
- **R-EUR-11** Refunds: in the year of the expense a refund reduces the original category; in a
  later year it is income. _Implemented in:_ `apps/api/src/modules/allocation/allocate.ts`,
  `packages/domain/src/euer/calc/calculate.ts`.

## 11. Start categories

A supplied, extensible set. Every category has an explanatory text and points to an internal EÜR
position; line and code refer to the form **2025** (read from the form). The form 2026 is not
verified yet (R-EUR-02). The set lives in
`apps/api/src/modules/categories/start-categories.ts`.

| Category                                                      | Direction | Internal position                           | Line 2025 (code)       |
| ------------------------------------------------------------- | --------- | ------------------------------------------- | ---------------------- |
| Turnover from invoices                                        | income    | `euer.be.ku`                                | 12 (111)               |
| Other income (cashback, refunds from previous years)          | income    | `euer.be.ku` + `euer.be.ku_nicht_steuerbar` | 12 (111) + 13 (119) ⚖️ |
| Sale of fixed assets                                          | income    | `euer.be.anlagenabgang`                     | 19 (102)               |
| VAT refund from the tax office                                | income    | `euer.be.ust_erstattung`                    | 18 (141)               |
| Third-party services (service providers, freelancers)         | expense   | `euer.ba.fremdleistungen`                   | 29 (110)               |
| Software, subscriptions and licenses                          | expense   | `euer.ba.edv_laufend`                       | 50 (228)               |
| Hosting and domains                                           | expense   | `euer.ba.edv_laufend`                       | 50 (228)               |
| Phone and internet                                            | expense   | `euer.ba.telekommunikation`                 | 43 (280)               |
| Rent, coworking                                               | expense   | `euer.ba.miete_raum`                        | 39 (150) ⚖️            |
| Home-office flat rate (own receipt)                           | expense   | `euer.ba.tagespauschale`                    | 66 (163)               |
| Contributions, fees, insurance                                | expense   | `euer.ba.beitraege`                         | 49 (223)               |
| Account fees and payment services                             | expense   | `euer.ba.uebrige`                           | 60 (183)               |
| Office supplies, postage, specialist literature               | expense   | `euer.ba.arbeitsmittel`                     | 51 (229)               |
| Advertising and marketing                                     | expense   | `euer.ba.werbung`                           | 54 (224)               |
| Training                                                      | expense   | `euer.ba.fortbildung`                       | 45 (281)               |
| Legal and tax advice, bookkeeping                             | expense   | `euer.ba.beratung`                          | 46 (194)               |
| Travel costs (accommodation, incidentals)                     | expense   | `euer.ba.reise_uebernachtung`               | 44 (221)               |
| Meal allowance (own receipt)                                  | expense   | `euer.ba.verpflegung`                       | 64 (171)               |
| Transport (public transport, rail, flight, taxi)              | expense   | `euer.ba.fahrt_sonstige`                    | 70 (146)               |
| Trips with a private vehicle (own receipt, mileage allowance) | expense   | `euer.ba.fahrt_privatkfz`                   | 71 (147)               |
| Entertainment (Bewirtung)                                     | expense   | `euer.ba.bewirtung`                         | 63 (175 / 165)         |
| Gifts                                                         | expense   | `euer.ba.geschenke`                         | 62 (174 / 164)         |
| Low-value assets (GWG)                                        | expense   | `euer.ba.gwg`                               | 36 (132)               |
| Depreciation hardware, furniture                              | expense   | `euer.ba.afa_beweglich`                     | 33 (130)               |
| Depreciation software above EUR 800                           | expense   | `euer.ba.afa_immateriell`                   | 32 (131)               |
| VAT payment to the tax office (§ 13b)                         | expense   | `euer.ba.ust_zahlung`                       | 58 (186)               |
| Other business expenses                                       | expense   | `euer.ba.uebrige`                           | 60 (183)               |
| Private withdrawal (also private taxes)                       | private   | `euer.privat.entnahmen`                     | 106 (122)              |
| Income tax / prepayment (private) (R-FRIST-02)                | private   | `euer.privat.entnahmen`                     | 106 (122)              |
| Private deposit                                               | private   | `euer.privat.einlagen`                      | 107 (123)              |
| Transfer between own accounts                                 | neutral   | –                                           | –                      |

Own categories require choosing an EÜR position with an explanatory text; "other business
expenses" is the last choice.

## 12. Proper bookkeeping and retention (GoBD)

- **R-GOBD-01** Immutability: finalized documents, imported bank lines, allocations and the
  audit log are technically locked against change. _Implemented in:_ database triggers (the
  `*_guards` migrations), `apps/api/src/kernel/audit/hash.ts`,
  `apps/api/src/kernel/audit/audit-log.ts`.
- **R-GOBD-02** Traceability: every figure of the EÜR can be traced back to the receipt; every
  change is in the log with time and author. _Implemented in:_
  `apps/api/src/modules/export/builder.ts`, `apps/web/src/modules/reports/EuerPage.tsx`.
- **R-GOBD-03** Completeness: gap-free number ranges (R-NUM-02); a work list for payments without
  a receipt (R-GOBD-07).
- **R-GOBD-04** Retention per object (`retention_class`, `retain_until`): invoices, receipts,
  bank statements 8 years; EÜR values, closings, log, procedure documentation 10 years; business
  letters (sent mails) 6 years – each from the end of the year of creation. BillJack deletes
  nothing automatically; a request to delete before the end of the period is refused and
  explained. _(§ 147 AO, § 14b UStG)_ _Implemented in:_ the columns of `invoices`, `receipts`,
  `bank_imports`, `mail_messages`, `euer_snapshots`; `apps/api/src/modules/delivery/deliver.ts`.
- **R-GOBD-05** Procedure documentation: [`verfahrensdokumentation.md`](verfahrensdokumentation.md)
  describes how receipts are captured, processed and secured (a German template to complete).
- **R-GOBD-06** Data access: a complete export in open formats is possible at any time; for an
  audit there is a read-only access (role `readonly`) and an export per year (data as CSV with a
  description + original files). _(§ 147 Abs. 6 AO)_ _Implemented in:_
  `apps/api/src/modules/export/builder.ts`.
- **R-GOBD-07** Timeliness: movements that have been unallocated for more than 10 days appear in
  the work list. Up to day 10 the entry is information, from day 11 a warning. _Implemented in:_
  `apps/api/src/modules/allocation/work-items.ts`.
- **R-GOBD-08** Cash book: a record per day, balance never negative, late entry only with a
  reason. The balance must not become negative on any day – not even through a back-dated
  movement. A movement of the cash account more than 10 days in the past requires a reason; it is
  stored with the movement and never changes. The cash payment of a receipt names the receipt as
  the reason. _Implemented in:_ `apps/api/src/modules/allocation/receipt-payment.ts`,
  `apps/api/src/modules/banking/transactions.ts`, `packages/domain/src/bank-import/balance.ts`.
- **R-GOBD-09** Own receipt (Eigenbeleg): if a third-party receipt is missing, BillJack creates an
  own receipt with the mandatory details (date, amount, recipient, occasion, reason for the
  absence). _Implemented in:_ `packages/domain/src/receipt/check.ts`,
  `apps/web/src/modules/receipts/components/SelfMadeSheet.tsx`.
- **R-GOBD-10** Historization: tax status, assignment category → EÜR position, number ranges and
  mandatory texts are versioned with validity; changes are in the log. _Implemented in:_
  `apps/api/src/modules/settings/changes/record.ts`,
  `apps/api/src/modules/settings/tax-status/service.ts`.

## 13. Fixed assets and depreciation

The register of fixed assets is a mandatory part of the EÜR as soon as fixed assets exist. Scope:
record, depreciate linearly, output the register.

- **R-AFA-01** A fixed asset arises from a receipt item (R-BEL-08) and carries: name, acquisition
  date, acquisition cost (gross for a small business), included input tax as information, useful
  life, method (`linear` · `gwg` immediate expense · `one_year_digital`), private share of use.
  The pool of small assets ("Sammelposten") is **planned, not built**. _Implemented in:_
  `apps/api/src/modules/assets/service.ts`, `packages/pdf/src/parts/asset-register.ts`.
- **R-AFA-02** Linear, month-exact depreciation from the month of acquisition, as a dated,
  immutable yearly booking; it acts in the EÜR without money flow (the only exception to the
  inflow principle besides R-EUR-06). _Implemented in:_ `packages/domain/src/assets/schedule.ts`,
  `apps/api/src/modules/assets/jobs.ts`, `apps/api/src/modules/reports/non-cash.ts`.
- **R-AFA-03** Disposal: date, proceeds (→ `euer.be.anlagenabgang`) and residual book value (→
  `euer.ba.restbuchwert`). The disposal names its kind: sale (with a reference to the outgoing
  invoice, once per invoice; its payments count as asset disposal and not in the total turnover,
  R-KU-06), withdrawal (value or reason) or scrapping (proceeds 0). _Implemented in:_
  `apps/api/src/modules/assets/service.ts`, `apps/api/src/modules/assets/euer-source.ts`.

## 14. Deadlines and dunning

- **R-FRIST-01** Filing of the income tax return and Anlage EÜR without an adviser: 31 July of
  the following year; if that is a Saturday, Sunday or public holiday, the next working day (for
  2026: Monday, 2 August 2027). Pre-return under R-KU-09: the 10th after the period. BillJack shows
  deadlines in the work list and never names them in help texts as a fixed date without this
  rule. _(§ 149 Abs. 2, § 108 Abs. 3 AO)_ _Implemented in:_
  `packages/domain/src/euer/calc/period.ts`, `apps/api/src/modules/reports/work-items.ts`.
- **R-MAHN-01** Default: invoices to private persons carry the note that default occurs 30 days
  after receipt. Default interest 5 (private) or 9 (business) percentage points above the base
  rate, flat fee EUR 40 only against businesses – as presets for dunning texts, never calculated
  automatically. The next dunning level is only suggested: once its days after the due date have
  passed, the level before it was written, and the payment deadline of the last letter has
  passed. _(§§ 286, 288 BGB)_ _Implemented in:_
  `apps/api/src/modules/dunning/service.ts`, `packages/domain/src/dunning/dunning.ts`.

## 15. Additional rules

- **R-PAY-01** A finalized invoice with a total > 0, the switch on and a valid issuer IBAN carries
  a payment QR code (GiroCode) per EPC069-12 (version 002, UTF-8, `SCT`). Recipient = account
  holder (otherwise company name), amount = payable sum from the snapshot (integer cents →
  `EUR#.##`), reference = invoice number. No code on drafts, corrections and cancellations. If
  the code cannot be built, the invoice is finalized without a code. _Implemented in:_
  `packages/domain/src/payment-code/epc.ts`.
- **R-RES-01** Reserve target = max(0, profit of the current year according to the EÜR source) ×
  the user's rate, commercially rounded to the cent. No preset rate, no extrapolation, no tax
  tariff. The reserve is not a booking. _Implemented in:_
  `packages/domain/src/tax-reserve/reserve.ts`.
- **R-FRIST-02** Income tax prepayments are due on 10 March, 10 June, 10 September and 10
  December (§ 37 Abs. 1 EStG); if the day is a Saturday, Sunday or public holiday, the next
  working day applies (as R-FRIST-01). Amounts come exclusively from the notice entered by the
  user. A quarter counts as paid if the sum paid in the year in the category "Income tax /
  prepayment (private)" reaches the sum of the amounts due so far. _Implemented in:_
  `packages/domain/src/tax-reserve/reserve.ts`, `apps/api/src/modules/tax-reserve/work-items.ts`.

---

## Open points

Where the software deliberately does less than the text above suggests, or where a legal question
is not settled. Nothing here is claimed as working.

**Described above but not built**

- **R-KU-11** (waiver and the five-year lock): only the year is stored (`waiver_year`); the lock on
  returning is not enforced.
- **R-KU-09**: the pre-return period is fixed to the calendar quarter. The column
  `tax_status_periods.filing_period` (`none`, `quarter`, `month`) exists in the schema, but the
  app does not use it, so month or quarter cannot be chosen.
- **R-BEL-08 / R-AFA-01**: the pool of small assets (Sammelposten) is not built.
- **R-GOBD-04**: `files` and `audit_log` carry no `retention_class` yet.

**Known gaps**

- Taken-over (legacy) invoices always count as domestic, and payments made before the takeover
  are missing from the total turnover (R-KU-06, R-KU-10).
- A number format with `%M` or `%D` and no separator can produce the same string for different
  dates; the number that is already taken is skipped (R-NUM-02, R-NUM-03).
- With the rule `run_to_next` the last service period can exceed the end date of the template
  (R-ABO-02).
- Cancelling an old cash receipt can fail on the cash balance; the case ends as a work-list entry
  (R-BEL-03).
- The withdrawal of a fixed asset books the value without money flow to `euer.be.anlagenabgang`;
  whether it also belongs on line 106 and how to value it (partial value) is not decided.
- A price reduction or refund on a fixed asset does not reduce its acquisition cost; the
  year-end check only shows a hint.
- The ELSTER help does not output zero values for lines 106/107.
- The reserve card counts all payments of the year as "paid"; the prepayment quarters use a
  first-in-first-out assignment (R-RES-01, R-FRIST-02).

**Legal questions not settled** (nothing is asserted; verify before relying on the behavior)

- A negative unit price in the XRechnung (rule BR-27 of the standard; only the official
  KoSIT validator shows it).
- The small-business note (§ 19) together with a note for services abroad on the same document.
- Dunning fees against consumers.
- Monthly average rate of the Federal Ministry of Finance versus the bank's rate for § 13b.
- The deadline for the § 13b pre-return in edge cases.
- Whether a withdrawal of a fixed asset must additionally appear on line 106.
