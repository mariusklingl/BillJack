ALTER TABLE "bank_imports" ADD COLUMN "statement_periods" jsonb;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "ignore_reason" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "ignore_note" text;--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "rc_base_input_cents" bigint;--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "rc_assumptions" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "bank_imports" ADD CONSTRAINT "bank_imports_statement_periods_check" CHECK ("bank_imports"."statement_periods" is null or jsonb_typeof("bank_imports"."statement_periods") = 'array');--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_ignore_reason_check" CHECK (("transactions"."ignore_reason" is null and "transactions"."ignore_note" is null)
        or ("transactions"."ignore_reason" is not null
            and "transactions"."ignore_reason" in ('own_transfer', 'bank_duplicate', 'private', 'other', 'legacy')
            and ("transactions"."ignore_reason" <> 'other' or "transactions"."ignore_note" is not null)
            and ("transactions"."ignore_note" is null or length("transactions"."ignore_note") between 1 and 500)));--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_rc_input_check" CHECK ("receipts"."rc_base_input_cents" is null
        or ("receipts"."rc_base_input_cents" >= 0 and "receipts"."reverse_charge" <> 'none'
            and "receipts"."original_amount_cents" is not null));--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_rc_assumptions_check" CHECK ("receipts"."rc_assumptions" <@ ARRAY['service_date_missing', 'invoice_date_missing',
            'exchange_rate_estimated']::text[]
        and ("receipts"."finalized_at" is not null or cardinality("receipts"."rc_assumptions") = 0));--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_exchange_rate_check" CHECK (("receipts"."exchange_rate" is null and "receipts"."exchange_rate_source" is null)
        or ("receipts"."exchange_rate" is not null and "receipts"."exchange_rate_source" is not null
            and "receipts"."exchange_rate_source" in ('estimated', 'payment')
            and "receipts"."original_amount_cents" is not null
            and "receipts"."exchange_rate" ~ '^[0-9]{1,12}\.[0-9]{6}$'));