CREATE TABLE "invoice_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"product_id" uuid,
	"name" text DEFAULT '' NOT NULL,
	"description" text,
	"quantity" numeric(12, 3) NOT NULL,
	"unit" text,
	"unit_code" text,
	"unit_price_cents" bigint NOT NULL,
	"discount_type" text,
	"discount_value" bigint,
	"tax_code" text DEFAULT 'KU19' NOT NULL,
	"tax_rate_bp" integer DEFAULT 0 NOT NULL,
	"net_cents" bigint NOT NULL,
	"tax_cents" bigint DEFAULT 0 NOT NULL,
	"gross_cents" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_items_position_check" CHECK ("invoice_items"."position" >= 1),
	CONSTRAINT "invoice_items_discount_check" CHECK (("invoice_items"."discount_type" is null and "invoice_items"."discount_value" is null)
        or ("invoice_items"."discount_type" = 'percent' and "invoice_items"."discount_value" between 1 and 10000)
        or ("invoice_items"."discount_type" = 'amount' and "invoice_items"."discount_value" >= 1)),
	CONSTRAINT "invoice_items_tax_code_check" CHECK ("invoice_items"."tax_code" in ('KU19', 'S19', 'S7', 'Z0', 'RC')),
	CONSTRAINT "invoice_items_tax_rate_check" CHECK ("invoice_items"."tax_rate_bp" between 0 and 10000),
	CONSTRAINT "invoice_items_ku_check" CHECK ("invoice_items"."tax_code" <> 'KU19' or ("invoice_items"."tax_rate_bp" = 0 and "invoice_items"."tax_cents" = 0 and "invoice_items"."net_cents" = "invoice_items"."gross_cents")),
	CONSTRAINT "invoice_items_sum_check" CHECK ("invoice_items"."net_cents" + "invoice_items"."tax_cents" = "invoice_items"."gross_cents")
);
--> statement-breakpoint
ALTER TABLE "invoice_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" text DEFAULT 'invoice' NOT NULL,
	"billing_kind" text DEFAULT 'standard' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"number" text,
	"revision" integer DEFAULT 1 NOT NULL,
	"contact_id" uuid,
	"recipient" jsonb,
	"issuer" jsonb,
	"place_of_supply" text DEFAULT 'DE' NOT NULL,
	"taxable_domestic" boolean DEFAULT true NOT NULL,
	"invoice_date" date,
	"service_date" date,
	"service_period_start" date,
	"service_period_end" date,
	"payment_term_days" integer,
	"due_date" date,
	"reference" text,
	"subject" text,
	"header_text" text,
	"footer_text" text,
	"header_text_resolved" text,
	"footer_text_resolved" text,
	"currency" char(3) DEFAULT 'EUR' NOT NULL,
	"price_mode" text DEFAULT 'gross' NOT NULL,
	"tax_mode" text,
	"total_discount_type" text,
	"total_discount_value" bigint,
	"net_cents" bigint DEFAULT 0 NOT NULL,
	"tax_cents" bigint DEFAULT 0 NOT NULL,
	"gross_cents" bigint DEFAULT 0 NOT NULL,
	"open_cents" bigint DEFAULT 0 NOT NULL,
	"corrects_invoice_id" uuid,
	"correction_kind" text,
	"correction_reason" text,
	"recurring_template_id" uuid,
	"recurring_period_start" date,
	"legacy" boolean DEFAULT false NOT NULL,
	"finalized_at" timestamp with time zone,
	"pdf_file_id" uuid,
	"pdf_sha256" text,
	"first_sent_at" timestamp with time zone,
	"retention_class" text DEFAULT 'invoice' NOT NULL,
	"retain_until" date,
	"search_text" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_kind_check" CHECK ("invoices"."kind" in ('invoice', 'correction')),
	CONSTRAINT "invoices_billing_kind_check" CHECK ("invoices"."billing_kind" in ('standard', 'advance', 'partial', 'final')),
	CONSTRAINT "invoices_status_check" CHECK ("invoices"."status" in ('draft', 'open', 'partially_paid', 'paid', 'cancelled')),
	CONSTRAINT "invoices_place_of_supply_check" CHECK ("invoices"."place_of_supply" in ('DE', 'EU_B2B', 'NON_EU_B2B')),
	CONSTRAINT "invoices_price_mode_check" CHECK ("invoices"."price_mode" in ('gross', 'net')),
	CONSTRAINT "invoices_tax_mode_check" CHECK ("invoices"."tax_mode" is null or "invoices"."tax_mode" in ('small_business', 'standard')),
	CONSTRAINT "invoices_currency_check" CHECK ("invoices"."currency" = 'EUR'),
	CONSTRAINT "invoices_revision_check" CHECK ("invoices"."revision" >= 1),
	CONSTRAINT "invoices_payment_term_check" CHECK ("invoices"."payment_term_days" is null or "invoices"."payment_term_days" between 0 and 365),
	CONSTRAINT "invoices_total_discount_check" CHECK (("invoices"."total_discount_type" is null and "invoices"."total_discount_value" is null)
        or ("invoices"."total_discount_type" = 'percent' and "invoices"."total_discount_value" between 1 and 10000)
        or ("invoices"."total_discount_type" = 'amount' and "invoices"."total_discount_value" >= 1)),
	CONSTRAINT "invoices_draft_check" CHECK (("invoices"."status" = 'draft') = ("invoices"."finalized_at" is null)),
	CONSTRAINT "invoices_draft_empty_check" CHECK ("invoices"."finalized_at" is not null
        or ("invoices"."number" is null and "invoices"."open_cents" = 0 and "invoices"."pdf_file_id" is null
            and "invoices"."issuer" is null and "invoices"."first_sent_at" is null
            and "invoices"."header_text_resolved" is null and "invoices"."footer_text_resolved" is null)),
	CONSTRAINT "invoices_finalized_complete_check" CHECK ("invoices"."finalized_at" is null
        or ("invoices"."number" is not null and "invoices"."invoice_date" is not null and "invoices"."recipient" is not null
            and "invoices"."issuer" is not null and "invoices"."tax_mode" is not null
            and "invoices"."pdf_file_id" is not null and "invoices"."pdf_sha256" ~ '^[0-9a-f]{64}$'
            and "invoices"."retain_until" is not null
            and "invoices"."header_text_resolved" is not null and "invoices"."footer_text_resolved" is not null
            and ("invoices"."service_date" is not null
                 or ("invoices"."service_period_start" is not null and "invoices"."service_period_end" is not null)))),
	CONSTRAINT "invoices_service_period_check" CHECK ("invoices"."service_period_start" is null or "invoices"."service_period_end" is null
        or "invoices"."service_period_start" <= "invoices"."service_period_end"),
	CONSTRAINT "invoices_open_range_check" CHECK ("invoices"."kind" <> 'invoice'
        or ("invoices"."gross_cents" >= 0 and "invoices"."open_cents" between 0 and "invoices"."gross_cents")),
	CONSTRAINT "invoices_paid_check" CHECK ("invoices"."status" <> 'paid' or "invoices"."open_cents" = 0),
	CONSTRAINT "invoices_correction_check" CHECK (("invoices"."kind" = 'invoice' and "invoices"."corrects_invoice_id" is null and "invoices"."correction_kind" is null)
        or ("invoices"."kind" = 'correction' and "invoices"."corrects_invoice_id" is not null
            and "invoices"."correction_kind" in ('cancellation', 'partial')))
);
--> statement-breakpoint
ALTER TABLE "invoices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_corrects_invoice_id_invoices_id_fk" FOREIGN KEY ("corrects_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_pdf_file_id_files_id_fk" FOREIGN KEY ("pdf_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_items_invoice_position_unique" ON "invoice_items" USING btree ("invoice_id","position");--> statement-breakpoint
CREATE INDEX "invoice_items_workspace_idx" ON "invoice_items" USING btree ("workspace_id","invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_workspace_kind_number_unique" ON "invoices" USING btree ("workspace_id","kind","number");--> statement-breakpoint
CREATE INDEX "invoices_workspace_status_date_idx" ON "invoices" USING btree ("workspace_id","status","invoice_date","id");--> statement-breakpoint
CREATE INDEX "invoices_workspace_contact_idx" ON "invoices" USING btree ("workspace_id","contact_id");--> statement-breakpoint
CREATE INDEX "invoices_workspace_due_idx" ON "invoices" USING btree ("workspace_id","due_date");--> statement-breakpoint
CREATE INDEX "invoices_corrects_idx" ON "invoices" USING btree ("corrects_invoice_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "invoice_items" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "invoices" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);