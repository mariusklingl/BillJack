# Data model

The tables of BillJack as they exist in the migrations (up to `0066_transaction_late_reason`).
The binding definition is the Drizzle schema in `packages/db/src/schema/<module>.ts` (one file per
module); this document explains it. Identifiers in the code are English; the German business
terms are mapped in [conventions.md](conventions.md) (glossary). Things that are **planned but not
built** are marked "planned".

Section numbers are stable: source code refers to them (for example "docs/data-model.md §6").

---

## 1. Conventions for all tables

| Topic        | Rule                                                                                                                                                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Primary key  | `id uuid` (UUIDv7, sortable by time), generated in the application, not in the database                                                                                                                                                    |
| Tenant       | `workspace_id uuid not null` on every business table, first column of every index, row-level security on                                                                                                                                   |
| Time         | `created_at`, `updated_at` as `timestamptz` (UTC); business days as `date`                                                                                                                                                                 |
| Author       | `created_by uuid` → `users` where it matters                                                                                                                                                                                               |
| Money        | `bigint` in cents (`*_cents`) + `currency char(3)`; never `float` or `numeric` for amounts                                                                                                                                                 |
| Quantities   | `numeric(12,3)`                                                                                                                                                                                                                            |
| Status       | `text` with a `CHECK` (values from `packages/contracts`); changes only through service actions                                                                                                                                             |
| Deleting     | no hard delete of business data; `archived_at` for master data, cancellation for documents                                                                                                                                                 |
| Copies       | documents store recipient and issuer as a **snapshot** (`jsonb`), so later master-data changes do not alter old documents                                                                                                                  |
| Immutability | enforced by triggers (marked 🔒 below): the protected parts of a row cannot be updated or deleted, and `TRUNCATE` is blocked on the same tables. Where a few fields may still change (status, open amount, a decision), the table says so. |
| Retention    | `invoices`, `receipts`, `bank_imports`, `mail_messages` and `euer_snapshots` carry `retention_class` and `retain_until` (R-GOBD-04). Nothing is deleted automatically. `files` and `audit_log` do not carry these columns yet (planned).   |

Two database roles exist: `billjack_migrator` (owns the schema, runs migrations) and
`billjack_app` (API and worker: no DDL, not the table owner, so row-level security applies);
a third read-only role is used by the backup. See [security.md](security.md) §4 and §7.

---

## 2. Kernel and identity

Schema files `identity.ts`, `kernel.ts`, `mail.ts`.

```
workspaces            id, name, timezone, disabled_at, created_at, updated_at
users                 id, email, name, initials, locale, email_verified, image, two_factor_enabled,
                      is_instance_admin, disabled_at          (+ better-auth tables below)
sessions              id, user_id, token, expires_at, ip_address, user_agent, active_workspace_id, authenticated_at
accounts              id, user_id, account_id, provider_id, password (Argon2id hash), tokens …
verifications         id, identifier, value, expires_at
two_factors           id, user_id, secret (sealed), backup_codes (keyed hashes), verified, failed_verification_count, locked_until
workspace_members     workspace_id, user_id, role ('owner'|'member'|'readonly')         UNIQUE(workspace_id, user_id)
workspace_invitations id, workspace_id, email, role, token_hash, expires_at, accepted_at, revoked_at, invited_by

files                 id, workspace_id, sha256, size_bytes, mime, storage_key, original_name, created_by          🔒
number_sequences      workspace_id, type, format, next_value, issued_count            UNIQUE(workspace_id, type)
outbox_events         id, workspace_id, type, version, payload jsonb, occurred_at, actor_kind, actor_id, actor_label,
                      request_id, entity_type, entity_id, summary, diff jsonb, dispatched_at
event_deliveries      workspace_id, event_id, handler, processed_at   (a handler's receipt: at-least-once, idempotent)
audit_log             id, workspace_id, seq, occurred_at, actor_kind ('user'|'api_token'|'job'), actor_id, actor_label,
                      action, entity_type, entity_id, summary, diff jsonb, request_id, event_id, prev_hash, hash   🔒
audit_chain_heads     workspace_id, last_seq, last_hash         (the end of each workspace's hash chain)
idempotency_keys      workspace_id, key, actor_id, method, path, request_hash, response_status, response_body, expires_at
security_events       id, occurred_at, kind, user_id, workspace_id, ip_address, user_agent, request_id, details
activities            id, workspace_id, entity_type, entity_id, contact_id, kind, occurred_at, actor_kind, actor_id,
                      actor_label, source_event_id, ref jsonb                                                   🔒

mail_accounts         id, workspace_id, is_default, from_name, from_email,
                      smtp_host, smtp_port, smtp_security, smtp_username, smtp_secret_enc, smtp_key_version,
                      imap_host, imap_port, imap_security, imap_username, imap_secret_enc, imap_key_version,
                      sent_folder, bcc_self, verified_at
mail_messages         id, workspace_id, account_id, entity_type, entity_id, resend_of_id, status, from_name, from_email,
                      to_addresses, cc_addresses, bcc_addresses, subject, body_text,
                      attachment_file_id, attachment_name, attachment_size_bytes, attachment_sha256,
                      message_id_header, attempts, next_attempt_at, last_failure_kind, last_failure_detail,
                      sent_at, failed_at, archive_state, business_letter, retention_class, retain_until   🔒 after sending
```

`number_sequences.type`: `invoice`, `correction`, `offer`, `contact`, `product`.
The job queue (pg-boss) keeps its own tables in a separate schema (`packages/db/src/jobs-schema.ts`),
created by the migration role because the application role has no DDL rights.

Planned, not built: generic `tags`/`taggings` tables (receipts have a `tags text[]` column; contacts
use `custom_fields`).

---

## 3. Master data

Schema files `settings.ts`, `contacts.ts`, `catalog.ts`, `categories.ts`.

```
company_profile       workspace_id (PK), name, name_addition, owner, legal_form, street, zip, city, country, phone,
                      email, website, tax_number, vat_id, logo_file_id, default_payment_term_days, default_unit_id,
                      own_private_ibans text[], writeoff_limit_cents, coverage_gap_days, stale_import_days
company_bank_details  id, workspace_id, bank_name, iban, bic, holder, show_on_documents      (at most one shown per workspace)
layout_settings       workspace_id (PK), logo_position, accent_color, font, footer_company, footer_contact, footer_bank,
                      return_address_line, fold_marks, payment_code
text_templates        id, workspace_id, kind, name, subject, body, is_default      (placeholders as {{key}})
                      at most one default per kind
units                 id, workspace_id, label, sort
settings_changes      id, workspace_id, area, field, old_value, new_value, changed_by, created_at       🔒
                      one row per changed field, values as readable text
tax_status_periods    id, workspace_id, valid_from, regime ('small_business'|'standard'), is_founding_year,
                      income_type ('trade'|'freelance'), vat_accounting ('cash'|'accrual'),
                      filing_period ('none'|'quarter'|'month'), waiver_year, reason, created_by        🔒
                      append-only, no `valid_to`: the row with the latest `valid_from` ≤ the day applies; with
                      equal start the one entered later

contacts              id, workspace_id, number, kind ('person'|'organization'), roles text[], salutation, title,
                      first_name, last_name, name_addition, organization_name, parent_organization_id, position,
                      form_of_address, payment_term_days, is_business, vat_id, buyer_reference (Leitweg-ID),
                      debtor_no, creditor_no, default_einvoice, notes, custom_fields jsonb, display_name,
                      search_text, archived_at            UNIQUE(workspace_id, number)
contact_addresses     id, workspace_id, contact_id, label, street, address_addition, zip, city, country, is_billing, sort
contact_channels      id, workspace_id, contact_id, kind ('phone'|'email'|'web'), value, label, is_billing_email, sort
contact_bank_accounts id, workspace_id, contact_id, iban, holder        (used to match payments)
                      child tables carry `workspace_id` too (row-level security per table)

products              id, workspace_id, number, kind ('service'|'article'), name, description, unit (text),
                      price_cents, internal_note, search_text, archived_at

categories            id, workspace_id, key, name, description, group_key, sort,
                      direction ('income'|'expense'|'private_withdrawal'|'private_deposit'|'neutral'),
                      euer_position (stable key, e.g. 'euer.ba.edv_laufend'), euer_position_memo,
                      allows_direct, is_recurring_default, default_private_share_pct,
                      required_details text[], is_system, archived_at
category_favorites    workspace_id, user_id, category_id
```

`categories.direction = 'neutral'` is for movements without EÜR effect (transfer between own
accounts).

**The EÜR schema is not a table.** It is a JSON file per tax year, `euer-schema/<year>.json`
(`taxYear`, `verified`, `source`, `lines[lineNo, positionKey, kennzahl, label, section, kind
('value'|'memo'|'sum'), sumOf]`), mirrored byte for byte in `packages/domain/src/euer/schema` (a
test compares both). Files exist for 2025 and 2026.

Categories point to a **stable internal position**, never directly to a line or code number:
lines move from year to year and codes are not unique in the form (R-EUR-02). `verified` says
whether the year's schema was checked against the official form. The tax status is a time
series; every rule asks for the status at a date (R-KU-03).

Planned, not built: `category_account_mappings` (category → SKR03/SKR04 account, for a DATEV
export) and `reference_rates` (monthly exchange rates, base interest). `payment_accounts`
(§6) already has `ledger_account_no`, contacts have `debtor_no`/`creditor_no`.

---

## 4. Outgoing documents

Schema files `invoices.ts`, `recurring.ts`, `offers.ts`, `dunning.ts`, `e-invoices.ts`.

```
invoices              id, workspace_id, kind ('invoice'|'correction'),
                      billing_kind ('standard'|'advance'|'partial'|'final')   (only 'standard' is used yet)
                      status ('draft'|'open'|'partially_paid'|'paid'|'cancelled'), revision,
                      number            NULL until finalized; UNIQUE(workspace_id, number)
                      contact_id, recipient jsonb, issuer jsonb,
                      invoice_date, service_date, service_period_start, service_period_end,
                      payment_term_days, due_date, reference, subject, header_text, footer_text,
                      header_text_resolved, footer_text_resolved,
                      currency, price_mode, tax_mode         (copy of the tax status at the service date, R-KU-03)
                      place_of_supply ('DE'|'EU_B2B'|'NON_EU_B2B'), taxable_domestic,
                      net_cents, tax_cents, gross_cents, open_cents,
                      total_discount_type, total_discount_value,
                      corrects_invoice_id, correction_kind ('cancellation'|'partial'), correction_reason,
                      recurring_template_id, recurring_period_start, payment_code,
                      legacy (invoice taken over from another system),
                      finalized_at, pdf_file_id, pdf_sha256, first_sent_at, retention_class, retain_until,
                      search_text, created_by
invoice_items         id, workspace_id, invoice_id, position, product_id, name, description, quantity, unit,
                      unit_code (UN/ECE Rec. 20), unit_price_cents, discount_type, discount_value,
                      tax_code ('KU19'|'S19'|'S7'|'Z0'|'RC'|…), tax_rate_bp, net_cents, tax_cents, gross_cents
invoice_e_invoices    id, workspace_id, invoice_id, format, format_version, file_id, sha256, created_by          🔒
```

🔒 Once `finalized_at` is set, only `status`, `open_cents` and `first_sent_at` (and the
cancellation link) may change; `invoice_items` are locked completely; `DELETE` is never allowed.

"Overdue" is **not** a stored status. It is derived: `status in ('open','partially_paid') and
due_date < today`.

```
recurring_templates   id, workspace_id, contact_id, status ('active'|'paused'|'ended'), revision,
                      content jsonb (invoice content: texts, items, payment term),
                      interval_count, interval_unit ('day'|'week'|'month'|'year'), start_date, end_date,
                      service_period_rule ('run_to_next'|'calendar_month'|'previous_month'|'none'),
                      automation ('remind'|'draft'|'finalize'|'finalize_and_send'),
                      mail_subject, mail_body, next_run_date, last_period_start, gross_cents, monthly_cents,
                      search_text, paused_at, ended_at, created_by                                            🔒 no delete; an ended template is frozen
recurring_runs        id, workspace_id, template_id, period_start, service_period_start, service_period_end, status,
                      outcome, issue, error_code, caught_up, trigger, invoice_id, mail_message_id, completed_at,
                      acknowledged_at, created_by      UNIQUE(template_id, period_start)

offers                id, workspace_id, status, number, revision, version, previous_offer_id, contact_id, recipient,
                      issuer, place_of_supply, offer_date, valid_until, reference, subject, header_text, footer_text,
                      currency, tax_mode, total_discount_type, total_discount_value, net_cents, tax_cents,
                      gross_cents, finalized_at, pdf_file_id, pdf_sha256, sent_at, decided_at, invoice_id, search_text
offer_items           id, workspace_id, offer_id, position, product_id, name, description, quantity, unit,
                      unit_price_cents, discount_type, discount_value, tax_code, tax_rate_bp, net_cents, tax_cents, gross_cents
dunning_levels        id, workspace_id, level, name, days_after_due, subject, letter_text, mail_body, fee_cents
dunning_notices       id, workspace_id, invoice_id, contact_id, level, level_name, notice_date, invoice_number, due_date,
                      payment_deadline, open_cents, fee_cents, interest_cents, total_cents, subject, letter_text,
                      mail_body, issuer, recipient, pdf_file_id, pdf_sha256, sent_at, created_by              🔒
```

The uniqueness of `(template_id, period_start)` guarantees that a period is never billed twice –
even if a job runs twice.

---

## 5. Receipts

Schema file `receipts.ts`; the e-invoice reader and the inbox (§8) create drafts here.

```
receipts              id, workspace_id, direction ('expense'|'income'),
                      status ('draft'|'open'|'partially_paid'|'paid'|'cancelled'), revision,
                      source ('upload'|'manual'|'transaction'|'self_made'|'email'|'e_invoice'),
                      number (the other side's number), receipt_date, contact_id, counterparty_name,
                      service_date, service_period_start, service_period_end, due_date,
                      is_recurring (R-BEL-09, basis of the ten-day rule),
                      gross_cents, open_cents, currency,
                      original_amount_cents, original_currency, exchange_rate, exchange_rate_source ('estimated'|'payment'),
                      reverse_charge ('none'|'eu'|'third_country'), rc_base_cents, rc_tax_cents, rc_period,
                      rc_base_input_cents, rc_assumptions text[]                                  (R-KU-09)
                      payment_method ('bank'|'cash'|'private'), paid_on,
                      self_made_occasion, self_made_reason                                         (R-GOBD-09)
                      source_transaction_id, replaces_receipt_id, tags text[], notes,
                      file_id, file_sha256, finalized_at, cancelled_at, cancel_reason,
                      retention_class, retain_until, search_text, created_by
receipt_items         id, workspace_id, receipt_id, position, category_id, amount_cents, description,
                      private_share_pct, private_cents, details jsonb (mandatory fields of the category, R-EUR-10),
                      stated_tax_rate_bp, stated_tax_cents      (VAT as information only, R-BEL-04)
```

🔒 After `finalized_at`: only `status`, `open_cents`, `cancelled_at`, `cancel_reason` and
`updated_at` may change; items are locked completely. Drafts can be changed and deleted.

---

## 6. Bank and allocation

Schema files `banking.ts`, `allocation.ts`.

```
payment_accounts      id, workspace_id, name, kind ('bank'|'cash'|'private'), system_key, currency, ledger_account_no,
                      iban, import_profile ('n26_csv'|'camt053'|'custom_csv'), opening_balance_cents, opening_date,
                      bank_balance_cents, bank_balance_date, archived_at
bank_import_mappings  id, workspace_id, account_id, mapping jsonb, header, header_signature, valid_from, created_by   🔒
                      column mapping of a `custom_csv` account
bank_coverage_confirmations id, workspace_id, account_id, from_date, to_date, kind, withdraws_id, created_by       🔒
                      "no movements in this period" (R-BANK-07)
bank_imports          id, workspace_id, account_id, file_id, profile, mapping_id, rows_total, rows_new, rows_duplicate,
                      rows_invalid, period_from, period_to, statement_periods, in_cents, out_cents,
                      balance_before_cents, balance_after_cents, bank_statement, retention_class, retain_until,
                      imported_at, created_by                                                                🔒
transactions          id, workspace_id, account_id, import_id (NULL = manual), booking_date, value_date,
                      counterparty_name, counterparty_iban, type, reference, amount_cents (signed),
                      bank_tx_id, end_to_end_id, mandate_ref (filled by camt.053),
                      original_amount_cents, original_currency, exchange_rate,
                      fingerprint, fingerprint_seq, raw jsonb, open_cents,
                      state ('open'|'partial'|'allocated'|'ignored'), ignore_reason, ignore_note, late_reason,
                      note, search_text, created_by
                      UNIQUE(account_id, fingerprint, fingerprint_seq)
```

🔒 Imported lines: only `open_cents`, `state`, `ignore_reason`, `ignore_note` and `note` may change.

```
allocations           id, workspace_id,
                      transaction_id, account_id     transaction_id is NULL only for kinds without money flow
                      target_type ('invoice'|'receipt'|'category'), invoice_id, receipt_id, category_id   exactly one set (CHECK)
                      amount_cents (signed),
                      kind ('payment'|'refund'|'writeoff'|'discount'|'direct'|'depreciation'),
                      recognized_on        default = booking day; decides the EÜR year
                      recognized_reason    required if recognized_on ≠ booking day ('ten_day_rule' or free text)
                      source ('manual'|'rule'|'suggestion'|'receipt_payment'), rule_id, suggestion_id,
                      reverses_allocation_id     "releasing" = counter-entry, never DELETE
                      note, created_by, created_at                                                           🔒
allocation_rules      id, workspace_id, name, priority, conditions jsonb, action jsonb, auto_apply,
                      hit_count, last_hit_at, active, archived_at, created_by
suggestions           id, workspace_id, capability, source ('rule'|'model:<id>'), confidence, subject_type, subject_id,
                      proposal jsonb, proposal_key, reason, bulk_confirmable,
                      status ('open'|'accepted'|'rejected'|'expired'), decided_at, decided_by            🔒 (decision only)
period_locks          workspace_id, tax_year, locked_at, locked_by                                           🔒
```

`open_cents` on invoices, receipts and transactions is a **maintained value** derived from
`allocations`. A consistency job recomputes it regularly and reports differences
(`allocation.inconsistency_found`).

---

## 7. Evaluation

Schema files `reports.ts`, `assets.ts`, `tax-reserve.ts`.

```
euer_snapshots        id, workspace_id, tax_year, generated_at, payload jsonb, payload_sha256, pdf_file_id, note,
                      created_by, retention_class, retain_until                                              🔒
```

The EÜR itself is **not stored**; it is computed from `allocations`:

| Target of the allocation               | flows into                                                                                            |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `invoice`                              | `euer.be.ku`; with `taxable_domestic = false` also the "of which" value; corrections/refunds negative |
| `receipt`                              | proportionally to the receipt's items → `category.euer_position`; private share → withdrawals         |
| `category` (direct booking)            | `category.euer_position`, among others withdrawals and deposits; `neutral` → nothing                  |
| depreciation (`kind = 'depreciation'`) | the depreciation position, without money flow (R-AFA-02)                                              |

The **total turnover** for the small-business limits (R-KU-06) is computed separately: payments on
invoices with `taxable_domestic = true` – not from the EÜR line.

`recognized_on` decides (inflow/outflow principle). A locked year (`period_locks`) prevents new or
released allocations with `recognized_on` in that year.

### 7a. Fixed assets

```
fixed_assets          id, workspace_id, receipt_id, receipt_item_id, name, acquired_on, cost_cents, input_tax_cents,
                      private_share_pct, private_cents, method ('linear'|'gwg'|'one_year_digital'), useful_life_months,
                      category_id, note, disposed_on, disposal_kind ('sale'|'withdrawal'|'scrapped'),
                      disposal_proceeds_cents, disposal_book_value_cents, disposal_note, disposal_invoice_id,
                      created_by                                                                             🔒 core fields
fixed_asset_bookings  id, workspace_id, asset_id, allocation_id, tax_year                                    🔒
```

Depreciation is an `allocation` with `kind = 'depreciation'` (dated, immutable). The pool of
small assets ("Sammelposten", § 6 Abs. 2a EStG) is **planned, not built**.

### 7b. Tax reserve

```
tax_reserve_settings  id, workspace_id, enabled, rate_bp, valid_from, created_by                             🔒
tax_prepayment_notices id, workspace_id, tax_year, q1_cents, q2_cents, q3_cents, q4_cents, notice_date, created_by 🔒
```

### 7c. Retention

Every table that must be retained (`invoices`, `receipts`, `bank_imports`, `mail_messages`,
`euer_snapshots`) carries `retention_class` and `retain_until` (R-GOBD-04). Nothing is deleted
automatically.

---

## 8. Mail inbox, AI, API access, export

```
inbound_mailboxes     id, workspace_id, account_id, enabled, folders, interval_minutes, sender_filter ('all'|'known_contacts'),
                      last_run_filtered, last_run_deferred, fetch_requested_at, last_fetch_at, last_success_at,
                      last_failure_kind, last_failure_detail
inbound_folder_cursors id, workspace_id, mailbox_id, folder, server_key, uid_validity, last_uid, retry_from_uid
inbound_messages      id, workspace_id, mailbox_id, folder, uid_validity, uid, message_id_header, from_address, subject,
                      sent_at, received_at, disposition, taken, sender_domain, sender_known, sender_contact_id   🔒
inbound_attachments   id, workspace_id, message_id, position, file_name, declared_type, size_bytes, state, skip_reason,
                      file_id, receipt_id, e_invoice_syntax, e_invoice_embedded, findings, ai_reading, payee_iban,
                      bank_warning, bank_confirmed_at, bank_confirmed_by                                          🔒

ai_settings           id, workspace_id, provider, model, base_url, api_key_enc, api_key_key_version, api_key_last4,
                      enabled_capabilities, consent_target, consent_given_at, consent_given_by, monthly_call_limit, verified_at
ai_calls              id, workspace_id, purpose, provider, model, subject_type, subject_id, status, failure_kind,
                      input_tokens, output_tokens, duration_ms, occurred_at, created_by, inbox_automatic   (no contents)  🔒
ai_suggestions        id, workspace_id, capability, source, call_id, subject_type, subject_id, proposal, field_confidence,
                      confidence, reason, status, decided_at, decided_by                                         🔒 (decision only)

api_tokens            id, workspace_id, user_id, name, token_prefix, token_hash, scopes text[], expires_at, last_used_at,
                      revoked_at, revoked_by                                                                     🔒 (revoking only)
webhooks              id, workspace_id, url, description, events, secret_enc, secret_key_version, status, paused_reason,
                      paused_at, consecutive_failures, last_delivery_at, last_success_at, created_by, deleted_at
webhook_deliveries    id, workspace_id, webhook_id, event_id, event_type, body, status, attempts, response_status,
                      failure_kind, next_attempt_at, last_attempt_at, delivered_at

search_documents      id, workspace_id, entity_type, entity_id, title, subtitle, document_date, amount_cents, status,
                      search_text, search_vector
digest_settings       id, workspace_id, enabled, cadence, weekly, weekday, with_amounts, send_empty, last_probe_at
digest_runs           id, workspace_id, period, status, failure, points, attempts, ran_at
export_jobs           id, workspace_id, kind, year, status, failure, requested_by, started_at, finished_at, expires_at,
                      file_id, size_bytes, sha256, table_count, row_count, file_count, ticket_hash, ticket_session_id,
                      ticket_expires_at, downloaded_at
import_runs           id, workspace_id, kind, file_id, mapping, rows_total, created_count, duplicate_count, invalid_count,
                      sum_cents, report, created_by                                                              🔒
```

Columns that hold sealed secrets (`*_secret_enc`, `api_key_enc`, `two_factors.secret`) are
announced by their modules; a test makes sure none is missing from the key-change command
([security.md](security.md) §5).

---

## 9. Relationships

```
contacts ──< invoices >── invoice_items >── products
    │            │  └── corrects_invoice_id (correction → original)
    │            └──< recurring_runs >── recurring_templates
    └──< receipts >── receipt_items >── categories >── EÜR schema file (via position + year)

payment_accounts ──< transactions ──< allocations >── invoices | receipts | categories
bank_imports ──< transactions
inbound_mailboxes ──< inbound_messages ──< inbound_attachments ──> receipts (drafts)
files ── referenced by invoices.pdf, receipts.file, bank_imports.file, company_profile.logo, …
```

---

## 10. Prepared for later

| Extension                  | Already in place                                                                                                                                                                               |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Standard VAT taxation      | `tax_status_periods`, tax codes and net/tax/gross per item (also filled in the small-business status), `place_of_supply`, `price_mode`                                                         |
| VAT pre-return, § 13b      | `receipts.reverse_charge`, `rc_*`, `tax_status_periods.filing_period` (monthly rates: planned `reference_rates`)                                                                               |
| DATEV export, double entry | `payment_accounts.ledger_account_no`, `debtor_no`/`creditor_no`; every receivable, payment and allocation is a dated, immutable event, so a journal can be derived (account mappings: planned) |
| E-invoice                  | `unit_code`, `tax_code`, `buyer_reference`, original file and extracted fields kept apart; `invoice_e_invoices`                                                                                |
| Bank connection            | `bank_tx_id`, `end_to_end_id`, `mandate_ref`, extensible import profiles                                                                                                                       |
| CRM / lead generation      | `contacts.roles`, `custom_fields`, `activities`                                                                                                                                                |
| AI                         | `suggestions` / `ai_suggestions` with source, confidence, decision; `ai_calls` without contents                                                                                                |
| Several people / companies | `workspace_id`, `workspace_members.role`, row-level security                                                                                                                                   |
| More document kinds        | `number_sequences.type`, `text_templates.kind`                                                                                                                                                 |
