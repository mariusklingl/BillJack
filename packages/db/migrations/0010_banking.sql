CREATE TABLE "bank_imports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"profile" text NOT NULL,
	"rows_total" integer NOT NULL,
	"rows_new" integer NOT NULL,
	"rows_duplicate" integer NOT NULL,
	"rows_invalid" integer NOT NULL,
	"period_from" date,
	"period_to" date,
	"in_cents" bigint DEFAULT 0 NOT NULL,
	"out_cents" bigint DEFAULT 0 NOT NULL,
	"balance_before_cents" bigint NOT NULL,
	"balance_after_cents" bigint NOT NULL,
	"retention_class" text DEFAULT 'bank_statement' NOT NULL,
	"retain_until" date NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	CONSTRAINT "bank_imports_profile_check" CHECK ("bank_imports"."profile" in ('n26_csv')),
	CONSTRAINT "bank_imports_counts_check" CHECK ("bank_imports"."rows_new" >= 0 and "bank_imports"."rows_duplicate" >= 0 and "bank_imports"."rows_invalid" >= 0
        and "bank_imports"."rows_total" = "bank_imports"."rows_new" + "bank_imports"."rows_duplicate" + "bank_imports"."rows_invalid"),
	CONSTRAINT "bank_imports_sums_check" CHECK ("bank_imports"."in_cents" >= 0 and "bank_imports"."out_cents" <= 0)
);
--> statement-breakpoint
ALTER TABLE "bank_imports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "payment_accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"system_key" text,
	"currency" char(3) DEFAULT 'EUR' NOT NULL,
	"ledger_account_no" text,
	"iban" text,
	"import_profile" text,
	"opening_balance_cents" bigint DEFAULT 0 NOT NULL,
	"opening_date" date,
	"bank_balance_cents" bigint,
	"bank_balance_date" date,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_accounts_kind_check" CHECK ("payment_accounts"."kind" in ('bank', 'cash', 'private')),
	CONSTRAINT "payment_accounts_system_key_check" CHECK ("payment_accounts"."system_key" is null or ("payment_accounts"."system_key" in ('cash', 'private') and "payment_accounts"."system_key" = "payment_accounts"."kind")),
	CONSTRAINT "payment_accounts_currency_check" CHECK ("payment_accounts"."currency" = 'EUR'),
	CONSTRAINT "payment_accounts_import_profile_check" CHECK ("payment_accounts"."import_profile" is null or ("payment_accounts"."kind" = 'bank' and "payment_accounts"."import_profile" in ('n26_csv'))),
	CONSTRAINT "payment_accounts_iban_check" CHECK ("payment_accounts"."iban" is null or ("payment_accounts"."kind" = 'bank' and "payment_accounts"."iban" ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$')),
	CONSTRAINT "payment_accounts_bank_balance_check" CHECK (("payment_accounts"."bank_balance_cents" is null) = ("payment_accounts"."bank_balance_date" is null))
);
--> statement-breakpoint
ALTER TABLE "payment_accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"import_id" uuid,
	"booking_date" date NOT NULL,
	"value_date" date,
	"counterparty_name" text,
	"counterparty_iban" text,
	"type" text NOT NULL,
	"reference" text,
	"amount_cents" bigint NOT NULL,
	"bank_tx_id" text,
	"end_to_end_id" text,
	"mandate_ref" text,
	"original_amount_cents" bigint,
	"original_currency" char(3),
	"exchange_rate" text,
	"fingerprint" text,
	"fingerprint_seq" integer,
	"raw" jsonb,
	"open_cents" bigint NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"note" text,
	"search_text" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transactions_type_check" CHECK ("transactions"."type" in ('transfer', 'direct_debit', 'card', 'card_refund', 'reward', 'fee', 'cash', 'other')),
	CONSTRAINT "transactions_state_check" CHECK ("transactions"."state" in ('open', 'partial', 'allocated', 'ignored')),
	CONSTRAINT "transactions_amount_check" CHECK ("transactions"."amount_cents" <> 0),
	CONSTRAINT "transactions_open_check" CHECK (("transactions"."state" in ('open', 'ignored') and "transactions"."open_cents" = abs("transactions"."amount_cents"))
        or ("transactions"."state" = 'partial' and "transactions"."open_cents" > 0 and "transactions"."open_cents" < abs("transactions"."amount_cents"))
        or ("transactions"."state" = 'allocated' and "transactions"."open_cents" = 0)),
	CONSTRAINT "transactions_origin_check" CHECK (("transactions"."import_id" is null and "transactions"."fingerprint" is null and "transactions"."fingerprint_seq" is null and "transactions"."raw" is null)
        or ("transactions"."import_id" is not null and "transactions"."fingerprint" ~ '^[0-9a-f]{64}$'
            and "transactions"."fingerprint_seq" >= 1 and "transactions"."raw" is not null)),
	CONSTRAINT "transactions_original_check" CHECK (("transactions"."original_amount_cents" is null and "transactions"."original_currency" is null and "transactions"."exchange_rate" is null)
        or ("transactions"."original_amount_cents" > 0 and "transactions"."original_currency" ~ '^[A-Z]{3}$'))
);
--> statement-breakpoint
ALTER TABLE "transactions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bank_imports" ADD CONSTRAINT "bank_imports_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_imports" ADD CONSTRAINT "bank_imports_account_id_payment_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."payment_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_imports" ADD CONSTRAINT "bank_imports_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_imports" ADD CONSTRAINT "bank_imports_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_account_id_payment_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."payment_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_import_id_bank_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."bank_imports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bank_imports_workspace_account_idx" ON "bank_imports" USING btree ("workspace_id","account_id","imported_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_accounts_workspace_name_unique" ON "payment_accounts" USING btree ("workspace_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "payment_accounts_workspace_system_unique" ON "payment_accounts" USING btree ("workspace_id","system_key");--> statement-breakpoint
CREATE UNIQUE INDEX "transactions_account_fingerprint_unique" ON "transactions" USING btree ("account_id","fingerprint","fingerprint_seq");--> statement-breakpoint
CREATE INDEX "transactions_workspace_account_date_idx" ON "transactions" USING btree ("workspace_id","account_id","booking_date","id");--> statement-breakpoint
CREATE INDEX "transactions_workspace_state_idx" ON "transactions" USING btree ("workspace_id","state","booking_date");--> statement-breakpoint
CREATE INDEX "transactions_workspace_iban_idx" ON "transactions" USING btree ("workspace_id","counterparty_iban");--> statement-breakpoint
CREATE INDEX "transactions_import_idx" ON "transactions" USING btree ("import_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "bank_imports" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "payment_accounts" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "transactions" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);