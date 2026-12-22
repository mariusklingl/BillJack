CREATE TABLE "receipt_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"receipt_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"category_id" uuid,
	"amount_cents" bigint,
	"description" text,
	"private_share_pct" integer DEFAULT 0 NOT NULL,
	"private_cents" bigint DEFAULT 0 NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"stated_tax_rate_bp" integer,
	"stated_tax_cents" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "receipt_items_position_check" CHECK ("receipt_items"."position" >= 1),
	CONSTRAINT "receipt_items_amount_check" CHECK ("receipt_items"."amount_cents" is null or "receipt_items"."amount_cents" > 0),
	CONSTRAINT "receipt_items_private_share_check" CHECK ("receipt_items"."private_share_pct" between 0 and 100),
	CONSTRAINT "receipt_items_private_cents_check" CHECK ("receipt_items"."private_cents" >= 0 and "receipt_items"."private_cents" <= coalesce("receipt_items"."amount_cents", 0)
        and ("receipt_items"."private_share_pct" > 0 or "receipt_items"."private_cents" = 0)),
	CONSTRAINT "receipt_items_stated_tax_check" CHECK (("receipt_items"."stated_tax_rate_bp" is null and "receipt_items"."stated_tax_cents" is null)
        or ("receipt_items"."stated_tax_rate_bp" is not null and "receipt_items"."stated_tax_cents" is not null
            and "receipt_items"."stated_tax_rate_bp" between 0 and 10000 and "receipt_items"."stated_tax_cents" >= 0
            and "receipt_items"."stated_tax_cents" <= coalesce("receipt_items"."amount_cents", 0))),
	CONSTRAINT "receipt_items_details_check" CHECK (jsonb_typeof("receipt_items"."details") = 'object')
);
--> statement-breakpoint
ALTER TABLE "receipt_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "receipts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"direction" text DEFAULT 'expense' NOT NULL,
	"number" text,
	"receipt_date" date,
	"contact_id" uuid,
	"counterparty_name" text,
	"service_date" date,
	"service_period_start" date,
	"service_period_end" date,
	"due_date" date,
	"is_recurring" boolean DEFAULT false NOT NULL,
	"gross_cents" bigint DEFAULT 0 NOT NULL,
	"open_cents" bigint DEFAULT 0 NOT NULL,
	"currency" char(3) DEFAULT 'EUR' NOT NULL,
	"original_amount_cents" bigint,
	"original_currency" char(3),
	"exchange_rate" text,
	"exchange_rate_source" text,
	"reverse_charge" text DEFAULT 'none' NOT NULL,
	"rc_base_cents" bigint,
	"rc_tax_cents" bigint,
	"rc_period" text,
	"payment_method" text DEFAULT 'bank' NOT NULL,
	"paid_on" date,
	"self_made_occasion" text,
	"self_made_reason" text,
	"source_transaction_id" uuid,
	"replaces_receipt_id" uuid,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"notes" text,
	"file_id" uuid,
	"file_sha256" text,
	"finalized_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"retention_class" text DEFAULT 'receipt' NOT NULL,
	"retain_until" date,
	"search_text" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "receipts_status_check" CHECK ("receipts"."status" in ('draft', 'open', 'partially_paid', 'paid', 'cancelled')),
	CONSTRAINT "receipts_source_check" CHECK ("receipts"."source" in ('upload', 'manual', 'transaction', 'self_made')),
	CONSTRAINT "receipts_direction_check" CHECK ("receipts"."direction" in ('expense', 'income')),
	CONSTRAINT "receipts_reverse_charge_check" CHECK ("receipts"."reverse_charge" in ('none', 'eu', 'third_country')),
	CONSTRAINT "receipts_payment_method_check" CHECK ("receipts"."payment_method" in ('bank', 'cash', 'private')),
	CONSTRAINT "receipts_currency_check" CHECK ("receipts"."currency" = 'EUR'),
	CONSTRAINT "receipts_revision_check" CHECK ("receipts"."revision" >= 1),
	CONSTRAINT "receipts_gross_check" CHECK ("receipts"."gross_cents" >= 0),
	CONSTRAINT "receipts_original_check" CHECK (("receipts"."original_amount_cents" is null and "receipts"."original_currency" is null)
        or ("receipts"."original_amount_cents" is not null and "receipts"."original_currency" is not null
            and "receipts"."original_amount_cents" > 0 and "receipts"."original_currency" ~ '^[A-Z]{3}$'
            and "receipts"."original_currency" <> 'EUR')),
	CONSTRAINT "receipts_service_period_check" CHECK (("receipts"."service_date" is null or ("receipts"."service_period_start" is null and "receipts"."service_period_end" is null))
        and ("receipts"."service_period_start" is null or "receipts"."service_period_end" is null
             or "receipts"."service_period_start" <= "receipts"."service_period_end")),
	CONSTRAINT "receipts_file_check" CHECK (("receipts"."file_id" is null and "receipts"."file_sha256" is null)
        or ("receipts"."file_id" is not null and "receipts"."file_sha256" is not null
            and "receipts"."file_sha256" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "receipts_self_made_check" CHECK (("receipts"."self_made_occasion" is null) = ("receipts"."self_made_reason" is null)),
	CONSTRAINT "receipts_replaces_check" CHECK ("receipts"."replaces_receipt_id" is null or "receipts"."replaces_receipt_id" <> "receipts"."id"),
	CONSTRAINT "receipts_rc_check" CHECK (("receipts"."reverse_charge" <> 'none' or ("receipts"."rc_base_cents" is null and "receipts"."rc_tax_cents" is null
            and "receipts"."rc_period" is null))
        and ("receipts"."rc_period" is null or "receipts"."rc_period" ~ '^[0-9]{4}-Q[1-4]$')
        and ("receipts"."rc_base_cents" is null or "receipts"."rc_base_cents" >= 0)
        and ("receipts"."rc_tax_cents" is null or "receipts"."rc_tax_cents" >= 0)),
	CONSTRAINT "receipts_draft_check" CHECK (("receipts"."status" = 'draft') = ("receipts"."finalized_at" is null)),
	CONSTRAINT "receipts_draft_empty_check" CHECK ("receipts"."finalized_at" is not null
        or ("receipts"."open_cents" = 0 and "receipts"."cancelled_at" is null and "receipts"."retain_until" is null
            and "receipts"."rc_base_cents" is null and "receipts"."rc_tax_cents" is null and "receipts"."rc_period" is null)),
	CONSTRAINT "receipts_finalized_complete_check" CHECK ("receipts"."finalized_at" is null
        or ("receipts"."receipt_date" is not null and "receipts"."counterparty_name" is not null
            and "receipts"."gross_cents" > 0 and "receipts"."retain_until" is not null
            and ("receipts"."file_id" is not null or "receipts"."self_made_reason" is not null)
            and (("receipts"."payment_method" = 'bank') = ("receipts"."paid_on" is null))
            and ("receipts"."reverse_charge" = 'none'
                 or ("receipts"."direction" = 'expense' and "receipts"."rc_base_cents" is not null
                     and "receipts"."rc_tax_cents" is not null and "receipts"."rc_period" is not null)))),
	CONSTRAINT "receipts_open_range_check" CHECK ("receipts"."open_cents" between 0 and "receipts"."gross_cents"),
	CONSTRAINT "receipts_paid_check" CHECK ("receipts"."status" <> 'paid' or "receipts"."open_cents" = 0),
	CONSTRAINT "receipts_cancelled_check" CHECK (("receipts"."status" = 'cancelled') = ("receipts"."cancelled_at" is not null)
        and ("receipts"."cancelled_at" is null or "receipts"."cancel_reason" is not null))
);
--> statement-breakpoint
ALTER TABLE "receipts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "receipt_items" ADD CONSTRAINT "receipt_items_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipt_items" ADD CONSTRAINT "receipt_items_receipt_id_receipts_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."receipts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipt_items" ADD CONSTRAINT "receipt_items_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_source_transaction_id_transactions_id_fk" FOREIGN KEY ("source_transaction_id") REFERENCES "public"."transactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_replaces_receipt_id_receipts_id_fk" FOREIGN KEY ("replaces_receipt_id") REFERENCES "public"."receipts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "receipt_items_receipt_position_unique" ON "receipt_items" USING btree ("receipt_id","position");--> statement-breakpoint
CREATE INDEX "receipt_items_workspace_idx" ON "receipt_items" USING btree ("workspace_id","receipt_id");--> statement-breakpoint
CREATE INDEX "receipt_items_workspace_category_idx" ON "receipt_items" USING btree ("workspace_id","category_id");--> statement-breakpoint
CREATE INDEX "receipts_workspace_status_date_idx" ON "receipts" USING btree ("workspace_id","status","receipt_date","id");--> statement-breakpoint
CREATE INDEX "receipts_workspace_created_idx" ON "receipts" USING btree ("workspace_id","created_at","id");--> statement-breakpoint
CREATE INDEX "receipts_workspace_contact_idx" ON "receipts" USING btree ("workspace_id","contact_id");--> statement-breakpoint
CREATE INDEX "receipts_workspace_due_idx" ON "receipts" USING btree ("workspace_id","due_date");--> statement-breakpoint
CREATE INDEX "receipts_workspace_file_hash_idx" ON "receipts" USING btree ("workspace_id","file_sha256");--> statement-breakpoint
CREATE INDEX "receipts_source_transaction_idx" ON "receipts" USING btree ("source_transaction_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "receipt_items" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "receipts" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);