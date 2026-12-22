CREATE TABLE "offer_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"offer_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"product_id" uuid,
	"name" text DEFAULT '' NOT NULL,
	"description" text,
	"quantity" numeric(12, 3) NOT NULL,
	"unit" text,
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
	CONSTRAINT "offer_items_position_check" CHECK ("offer_items"."position" >= 1),
	CONSTRAINT "offer_items_discount_check" CHECK (("offer_items"."discount_type" is null and "offer_items"."discount_value" is null)
        or ("offer_items"."discount_type" is not null and "offer_items"."discount_value" is not null
            and (("offer_items"."discount_type" = 'percent' and "offer_items"."discount_value" between 1 and 10000)
                 or ("offer_items"."discount_type" = 'amount' and "offer_items"."discount_value" >= 1)))),
	CONSTRAINT "offer_items_tax_code_check" CHECK ("offer_items"."tax_code" in ('KU19', 'S19', 'S7', 'Z0', 'RC')),
	CONSTRAINT "offer_items_tax_rate_check" CHECK ("offer_items"."tax_rate_bp" between 0 and 10000),
	CONSTRAINT "offer_items_ku_check" CHECK ("offer_items"."tax_code" <> 'KU19' or ("offer_items"."tax_rate_bp" = 0 and "offer_items"."tax_cents" = 0 and "offer_items"."net_cents" = "offer_items"."gross_cents")),
	CONSTRAINT "offer_items_sum_check" CHECK ("offer_items"."net_cents" + "offer_items"."tax_cents" = "offer_items"."gross_cents")
);
--> statement-breakpoint
ALTER TABLE "offer_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "offers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"number" text,
	"revision" integer DEFAULT 1 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"previous_offer_id" uuid,
	"contact_id" uuid,
	"recipient" jsonb,
	"issuer" jsonb,
	"place_of_supply" text DEFAULT 'DE' NOT NULL,
	"offer_date" date,
	"valid_until" date,
	"reference" text,
	"subject" text,
	"header_text" text,
	"footer_text" text,
	"header_text_resolved" text,
	"footer_text_resolved" text,
	"currency" char(3) DEFAULT 'EUR' NOT NULL,
	"tax_mode" text,
	"total_discount_type" text,
	"total_discount_value" bigint,
	"net_cents" bigint DEFAULT 0 NOT NULL,
	"tax_cents" bigint DEFAULT 0 NOT NULL,
	"gross_cents" bigint DEFAULT 0 NOT NULL,
	"finalized_at" timestamp with time zone,
	"pdf_file_id" uuid,
	"pdf_sha256" text,
	"sent_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"invoice_id" uuid,
	"search_text" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "offers_status_check" CHECK ("offers"."status" in ('draft', 'open', 'accepted', 'rejected', 'superseded')),
	CONSTRAINT "offers_place_of_supply_check" CHECK ("offers"."place_of_supply" in ('DE', 'EU_B2B', 'NON_EU_B2B')),
	CONSTRAINT "offers_tax_mode_check" CHECK ("offers"."tax_mode" is null or "offers"."tax_mode" in ('small_business', 'standard')),
	CONSTRAINT "offers_currency_check" CHECK ("offers"."currency" = 'EUR'),
	CONSTRAINT "offers_revision_check" CHECK ("offers"."revision" >= 1),
	CONSTRAINT "offers_version_check" CHECK ("offers"."version" >= 1),
	CONSTRAINT "offers_version_previous_check" CHECK (("offers"."previous_offer_id" is null and "offers"."version" = 1)
        or ("offers"."previous_offer_id" is not null and "offers"."version" > 1)),
	CONSTRAINT "offers_total_discount_check" CHECK (("offers"."total_discount_type" is null and "offers"."total_discount_value" is null)
        or ("offers"."total_discount_type" is not null and "offers"."total_discount_value" is not null
            and (("offers"."total_discount_type" = 'percent' and "offers"."total_discount_value" between 1 and 10000)
                 or ("offers"."total_discount_type" = 'amount' and "offers"."total_discount_value" >= 1)))),
	CONSTRAINT "offers_valid_until_check" CHECK ("offers"."status" = 'draft' or "offers"."valid_until" >= "offers"."offer_date"),
	CONSTRAINT "offers_draft_check" CHECK (("offers"."status" = 'draft') = ("offers"."finalized_at" is null)),
	CONSTRAINT "offers_draft_empty_check" CHECK ("offers"."finalized_at" is not null
        or ("offers"."number" is null and "offers"."pdf_file_id" is null and "offers"."pdf_sha256" is null
            and "offers"."issuer" is null and "offers"."sent_at" is null and "offers"."decided_at" is null
            and "offers"."invoice_id" is null and "offers"."header_text_resolved" is null
            and "offers"."footer_text_resolved" is null)),
	CONSTRAINT "offers_finalized_complete_check" CHECK ("offers"."finalized_at" is null
        or ("offers"."number" is not null and "offers"."offer_date" is not null and "offers"."valid_until" is not null
            and "offers"."recipient" is not null and "offers"."issuer" is not null and "offers"."tax_mode" is not null
            and "offers"."pdf_file_id" is not null and "offers"."pdf_sha256" is not null
            and "offers"."pdf_sha256" ~ '^[0-9a-f]{64}$'
            and "offers"."header_text_resolved" is not null and "offers"."footer_text_resolved" is not null)),
	CONSTRAINT "offers_decided_check" CHECK (("offers"."status" in ('accepted', 'rejected') and "offers"."decided_at" is not null)
        or ("offers"."status" in ('draft', 'open') and "offers"."decided_at" is null)
        or "offers"."status" = 'superseded'),
	CONSTRAINT "offers_invoice_check" CHECK ("offers"."invoice_id" is null or "offers"."status" = 'accepted'),
	CONSTRAINT "offers_amounts_check" CHECK ("offers"."net_cents" + "offers"."tax_cents" = "offers"."gross_cents")
);
--> statement-breakpoint
ALTER TABLE "offers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "dunning_levels" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"level" integer NOT NULL,
	"name" text NOT NULL,
	"days_after_due" integer NOT NULL,
	"subject" text NOT NULL,
	"letter_text" text NOT NULL,
	"mail_body" text NOT NULL,
	"fee_cents" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dunning_levels_level_check" CHECK ("dunning_levels"."level" between 1 and 5),
	CONSTRAINT "dunning_levels_days_check" CHECK ("dunning_levels"."days_after_due" between 1 and 365),
	CONSTRAINT "dunning_levels_fee_check" CHECK ("dunning_levels"."fee_cents" is null or "dunning_levels"."fee_cents" >= 0)
);
--> statement-breakpoint
ALTER TABLE "dunning_levels" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "dunning_notices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"contact_id" uuid,
	"level" integer NOT NULL,
	"level_name" text NOT NULL,
	"notice_date" date NOT NULL,
	"invoice_number" text NOT NULL,
	"due_date" date NOT NULL,
	"payment_deadline" date NOT NULL,
	"open_cents" bigint NOT NULL,
	"fee_cents" bigint NOT NULL,
	"interest_cents" bigint NOT NULL,
	"total_cents" bigint NOT NULL,
	"subject" text NOT NULL,
	"letter_text" text NOT NULL,
	"mail_body" text NOT NULL,
	"issuer" jsonb NOT NULL,
	"recipient" jsonb NOT NULL,
	"pdf_file_id" uuid NOT NULL,
	"pdf_sha256" char(64) NOT NULL,
	"sent_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dunning_notices_level_check" CHECK ("dunning_notices"."level" between 1 and 5),
	CONSTRAINT "dunning_notices_amounts_check" CHECK ("dunning_notices"."open_cents" > 0 and "dunning_notices"."fee_cents" >= 0 and "dunning_notices"."interest_cents" >= 0
        and "dunning_notices"."total_cents" = "dunning_notices"."open_cents" + "dunning_notices"."fee_cents" + "dunning_notices"."interest_cents"),
	CONSTRAINT "dunning_notices_deadline_check" CHECK ("dunning_notices"."payment_deadline" >= "dunning_notices"."notice_date"),
	CONSTRAINT "dunning_notices_sha_check" CHECK ("dunning_notices"."pdf_sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "dunning_notices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "invoice_e_invoices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"format" text NOT NULL,
	"format_version" text NOT NULL,
	"file_id" uuid NOT NULL,
	"sha256" char(64) NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_e_invoices_format_check" CHECK ("invoice_e_invoices"."format" in ('xrechnung_cii')),
	CONSTRAINT "invoice_e_invoices_sha_check" CHECK ("invoice_e_invoices"."sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "invoice_e_invoices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mail_messages" DROP CONSTRAINT "mail_messages_entity_type_check";--> statement-breakpoint
ALTER TABLE "offer_items" ADD CONSTRAINT "offer_items_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_items" ADD CONSTRAINT "offer_items_offer_id_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."offers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_items" ADD CONSTRAINT "offer_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offers" ADD CONSTRAINT "offers_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offers" ADD CONSTRAINT "offers_previous_offer_id_offers_id_fk" FOREIGN KEY ("previous_offer_id") REFERENCES "public"."offers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offers" ADD CONSTRAINT "offers_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offers" ADD CONSTRAINT "offers_pdf_file_id_files_id_fk" FOREIGN KEY ("pdf_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offers" ADD CONSTRAINT "offers_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offers" ADD CONSTRAINT "offers_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dunning_levels" ADD CONSTRAINT "dunning_levels_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dunning_notices" ADD CONSTRAINT "dunning_notices_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dunning_notices" ADD CONSTRAINT "dunning_notices_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dunning_notices" ADD CONSTRAINT "dunning_notices_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dunning_notices" ADD CONSTRAINT "dunning_notices_pdf_file_id_files_id_fk" FOREIGN KEY ("pdf_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dunning_notices" ADD CONSTRAINT "dunning_notices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_e_invoices" ADD CONSTRAINT "invoice_e_invoices_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_e_invoices" ADD CONSTRAINT "invoice_e_invoices_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_e_invoices" ADD CONSTRAINT "invoice_e_invoices_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_e_invoices" ADD CONSTRAINT "invoice_e_invoices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "offer_items_offer_position_unique" ON "offer_items" USING btree ("offer_id","position");--> statement-breakpoint
CREATE INDEX "offer_items_workspace_idx" ON "offer_items" USING btree ("workspace_id","offer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "offers_workspace_number_unique" ON "offers" USING btree ("workspace_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "offers_invoice_unique" ON "offers" USING btree ("invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "offers_previous_unique" ON "offers" USING btree ("previous_offer_id");--> statement-breakpoint
CREATE INDEX "offers_workspace_status_date_idx" ON "offers" USING btree ("workspace_id","status","offer_date","id");--> statement-breakpoint
CREATE INDEX "offers_workspace_contact_idx" ON "offers" USING btree ("workspace_id","contact_id");--> statement-breakpoint
CREATE UNIQUE INDEX "dunning_levels_workspace_level_idx" ON "dunning_levels" USING btree ("workspace_id","level");--> statement-breakpoint
CREATE INDEX "dunning_notices_invoice_idx" ON "dunning_notices" USING btree ("workspace_id","invoice_id","level");--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_e_invoices_invoice_format_idx" ON "invoice_e_invoices" USING btree ("workspace_id","invoice_id","format");--> statement-breakpoint
ALTER TABLE "mail_messages" ADD CONSTRAINT "mail_messages_entity_type_check" CHECK ("mail_messages"."entity_type" in ('invoice', 'offer', 'dunning_notice'));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "offer_items" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "offers" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "dunning_levels" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "dunning_notices" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "invoice_e_invoices" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);