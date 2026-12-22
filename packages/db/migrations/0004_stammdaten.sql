CREATE TABLE "contact_addresses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"label" text,
	"street" text NOT NULL,
	"address_addition" text,
	"zip" text NOT NULL,
	"city" text NOT NULL,
	"country" text DEFAULT 'DE' NOT NULL,
	"is_billing" boolean DEFAULT false NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "contact_addresses_country_check" CHECK ("contact_addresses"."country" ~ '^[A-Z]{2}$')
);
--> statement-breakpoint
ALTER TABLE "contact_addresses" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "contact_bank_accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"iban" text NOT NULL,
	"holder" text,
	CONSTRAINT "contact_bank_accounts_iban_check" CHECK ("contact_bank_accounts"."iban" ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$')
);
--> statement-breakpoint
ALTER TABLE "contact_bank_accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "contact_channels" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"value" text NOT NULL,
	"label" text,
	"is_billing_email" boolean DEFAULT false NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "contact_channels_kind_check" CHECK ("contact_channels"."kind" in ('phone', 'email', 'web')),
	CONSTRAINT "contact_channels_billing_email_check" CHECK (not "contact_channels"."is_billing_email" or "contact_channels"."kind" = 'email')
);
--> statement-breakpoint
ALTER TABLE "contact_channels" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "contacts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"number" text,
	"kind" text NOT NULL,
	"roles" text[] DEFAULT '{}'::text[] NOT NULL,
	"salutation" text,
	"title" text,
	"first_name" text,
	"last_name" text,
	"name_addition" text,
	"organization_name" text,
	"parent_organization_id" uuid,
	"position" text,
	"form_of_address" text DEFAULT 'formal' NOT NULL,
	"payment_term_days" integer,
	"is_business" boolean DEFAULT false NOT NULL,
	"vat_id" text,
	"notes" text,
	"custom_fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"default_einvoice" boolean DEFAULT false NOT NULL,
	"buyer_reference" text,
	"debtor_no" text,
	"creditor_no" text,
	"display_name" text NOT NULL,
	"search_text" text DEFAULT '' NOT NULL,
	"archived_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contacts_kind_check" CHECK ("contacts"."kind" in ('person', 'organization')),
	CONSTRAINT "contacts_roles_check" CHECK ("contacts"."roles" <@ array['customer', 'supplier', 'partner', 'lead']::text[]),
	CONSTRAINT "contacts_salutation_check" CHECK ("contacts"."salutation" is null or "contacts"."salutation" in ('mr', 'ms')),
	CONSTRAINT "contacts_form_of_address_check" CHECK ("contacts"."form_of_address" in ('formal', 'informal')),
	CONSTRAINT "contacts_payment_term_check" CHECK ("contacts"."payment_term_days" is null or "contacts"."payment_term_days" between 0 and 365),
	CONSTRAINT "contacts_name_check" CHECK (("contacts"."kind" = 'person' and "contacts"."last_name" is not null) or ("contacts"."kind" = 'organization' and "contacts"."organization_name" is not null)),
	CONSTRAINT "contacts_parent_check" CHECK ("contacts"."parent_organization_id" is null or "contacts"."kind" = 'person')
);
--> statement-breakpoint
ALTER TABLE "contacts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "company_bank_details" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"bank_name" text NOT NULL,
	"iban" text NOT NULL,
	"bic" text,
	"holder" text NOT NULL,
	"show_on_documents" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "company_bank_details_iban_check" CHECK ("company_bank_details"."iban" ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$')
);
--> statement-breakpoint
ALTER TABLE "company_bank_details" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "company_profile" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"name" text,
	"name_addition" text,
	"owner" text,
	"legal_form" text,
	"street" text,
	"zip" text,
	"city" text,
	"country" text DEFAULT 'DE' NOT NULL,
	"phone" text,
	"email" text,
	"website" text,
	"tax_number" text,
	"vat_id" text,
	"logo_file_id" uuid,
	"default_payment_term_days" integer DEFAULT 14 NOT NULL,
	"default_unit_id" uuid,
	"own_private_ibans" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "company_profile_country_check" CHECK ("company_profile"."country" ~ '^[A-Z]{2}$'),
	CONSTRAINT "company_profile_payment_term_check" CHECK ("company_profile"."default_payment_term_days" between 0 and 365)
);
--> statement-breakpoint
ALTER TABLE "company_profile" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "layout_settings" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"logo_position" text DEFAULT 'left' NOT NULL,
	"accent_color" text DEFAULT '#1f4a5c' NOT NULL,
	"font" text DEFAULT 'source_sans_3' NOT NULL,
	"footer_company" boolean DEFAULT true NOT NULL,
	"footer_contact" boolean DEFAULT true NOT NULL,
	"footer_bank" boolean DEFAULT true NOT NULL,
	"return_address_line" boolean DEFAULT true NOT NULL,
	"fold_marks" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "layout_settings_logo_position_check" CHECK ("layout_settings"."logo_position" in ('left', 'center', 'right')),
	CONSTRAINT "layout_settings_font_check" CHECK ("layout_settings"."font" in ('source_sans_3')),
	CONSTRAINT "layout_settings_accent_color_check" CHECK ("layout_settings"."accent_color" ~ '^#[0-9a-f]{6}$')
);
--> statement-breakpoint
ALTER TABLE "layout_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "settings_changes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"area" text NOT NULL,
	"field" text NOT NULL,
	"old_value" text,
	"new_value" text,
	"changed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "settings_changes_area_check" CHECK ("settings_changes"."area" in ('company', 'tax_status', 'bank_details', 'numbering', 'text_template', 'layout', 'units'))
);
--> statement-breakpoint
ALTER TABLE "settings_changes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tax_status_periods" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"valid_from" date NOT NULL,
	"regime" text NOT NULL,
	"is_founding_year" boolean DEFAULT false NOT NULL,
	"income_type" text NOT NULL,
	"vat_accounting" text,
	"filing_period" text DEFAULT 'none' NOT NULL,
	"waiver_year" integer,
	"reason" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_status_periods_regime_check" CHECK ("tax_status_periods"."regime" in ('small_business', 'standard')),
	CONSTRAINT "tax_status_periods_income_type_check" CHECK ("tax_status_periods"."income_type" in ('trade', 'freelance')),
	CONSTRAINT "tax_status_periods_vat_accounting_check" CHECK ("tax_status_periods"."vat_accounting" is null or "tax_status_periods"."vat_accounting" in ('cash', 'accrual')),
	CONSTRAINT "tax_status_periods_filing_period_check" CHECK ("tax_status_periods"."filing_period" in ('none', 'quarter', 'month'))
);
--> statement-breakpoint
ALTER TABLE "tax_status_periods" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "text_templates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"subject" text,
	"body" text NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "text_templates_kind_check" CHECK ("text_templates"."kind" in ('invoice_header', 'invoice_footer', 'correction_header', 'correction_footer', 'mail_invoice', 'mail_correction', 'mail_reminder', 'small_business_notice'))
);
--> statement-breakpoint
ALTER TABLE "text_templates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "units" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"label" text NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "units" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "contact_addresses" ADD CONSTRAINT "contact_addresses_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_addresses" ADD CONSTRAINT "contact_addresses_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_bank_accounts" ADD CONSTRAINT "contact_bank_accounts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_bank_accounts" ADD CONSTRAINT "contact_bank_accounts_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_channels" ADD CONSTRAINT "contact_channels_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_channels" ADD CONSTRAINT "contact_channels_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_parent_organization_id_contacts_id_fk" FOREIGN KEY ("parent_organization_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_bank_details" ADD CONSTRAINT "company_bank_details_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_profile" ADD CONSTRAINT "company_profile_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_profile" ADD CONSTRAINT "company_profile_logo_file_id_files_id_fk" FOREIGN KEY ("logo_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_profile" ADD CONSTRAINT "company_profile_default_unit_id_units_id_fk" FOREIGN KEY ("default_unit_id") REFERENCES "public"."units"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "layout_settings" ADD CONSTRAINT "layout_settings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings_changes" ADD CONSTRAINT "settings_changes_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings_changes" ADD CONSTRAINT "settings_changes_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_status_periods" ADD CONSTRAINT "tax_status_periods_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_status_periods" ADD CONSTRAINT "tax_status_periods_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_templates" ADD CONSTRAINT "text_templates_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "units" ADD CONSTRAINT "units_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contact_addresses_contact_idx" ON "contact_addresses" USING btree ("workspace_id","contact_id");--> statement-breakpoint
CREATE UNIQUE INDEX "contact_addresses_one_billing" ON "contact_addresses" USING btree ("contact_id") WHERE "contact_addresses"."is_billing";--> statement-breakpoint
CREATE INDEX "contact_bank_accounts_contact_idx" ON "contact_bank_accounts" USING btree ("workspace_id","contact_id");--> statement-breakpoint
CREATE INDEX "contact_bank_accounts_iban_idx" ON "contact_bank_accounts" USING btree ("workspace_id","iban");--> statement-breakpoint
CREATE INDEX "contact_channels_contact_idx" ON "contact_channels" USING btree ("workspace_id","contact_id");--> statement-breakpoint
CREATE UNIQUE INDEX "contact_channels_one_billing_email" ON "contact_channels" USING btree ("contact_id") WHERE "contact_channels"."is_billing_email";--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_workspace_number_unique" ON "contacts" USING btree ("workspace_id","number");--> statement-breakpoint
CREATE INDEX "contacts_workspace_name_idx" ON "contacts" USING btree ("workspace_id","display_name","id");--> statement-breakpoint
CREATE INDEX "contacts_workspace_parent_idx" ON "contacts" USING btree ("workspace_id","parent_organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "company_bank_details_one_on_documents" ON "company_bank_details" USING btree ("workspace_id") WHERE "company_bank_details"."show_on_documents";--> statement-breakpoint
CREATE INDEX "settings_changes_workspace_idx" ON "settings_changes" USING btree ("workspace_id","id");--> statement-breakpoint
CREATE INDEX "tax_status_periods_workspace_idx" ON "tax_status_periods" USING btree ("workspace_id","valid_from","id");--> statement-breakpoint
CREATE UNIQUE INDEX "text_templates_one_default_per_kind" ON "text_templates" USING btree ("workspace_id","kind") WHERE "text_templates"."is_default";--> statement-breakpoint
CREATE INDEX "text_templates_workspace_kind_idx" ON "text_templates" USING btree ("workspace_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "units_workspace_label_unique" ON "units" USING btree ("workspace_id","label");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "contact_addresses" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "contact_bank_accounts" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "contact_channels" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "contacts" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "company_bank_details" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "company_profile" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "layout_settings" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "settings_changes" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "tax_status_periods" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "text_templates" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "units" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);