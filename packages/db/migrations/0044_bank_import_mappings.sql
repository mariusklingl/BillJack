CREATE TABLE "bank_import_mappings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"mapping" jsonb NOT NULL,
	"header" jsonb NOT NULL,
	"header_signature" text NOT NULL,
	"valid_from" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_import_mappings_mapping_check" CHECK (jsonb_typeof("bank_import_mappings"."mapping") = 'object'),
	CONSTRAINT "bank_import_mappings_header_check" CHECK (jsonb_typeof("bank_import_mappings"."header") = 'array'),
	CONSTRAINT "bank_import_mappings_signature_check" CHECK ("bank_import_mappings"."header_signature" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "bank_import_mappings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bank_imports" ADD COLUMN "mapping_id" uuid;--> statement-breakpoint
ALTER TABLE "bank_import_mappings" ADD CONSTRAINT "bank_import_mappings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_import_mappings" ADD CONSTRAINT "bank_import_mappings_account_id_payment_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."payment_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_import_mappings" ADD CONSTRAINT "bank_import_mappings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bank_import_mappings_workspace_account_idx" ON "bank_import_mappings" USING btree ("workspace_id","account_id","valid_from","id");--> statement-breakpoint
ALTER TABLE "bank_imports" ADD CONSTRAINT "bank_imports_mapping_id_bank_import_mappings_id_fk" FOREIGN KEY ("mapping_id") REFERENCES "public"."bank_import_mappings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_imports" ADD CONSTRAINT "bank_imports_mapping_check" CHECK ("bank_imports"."mapping_id" is null or "bank_imports"."profile" = 'custom_csv');--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "bank_import_mappings" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);