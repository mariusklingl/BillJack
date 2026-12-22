CREATE TABLE "tax_prepayment_notices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"tax_year" integer NOT NULL,
	"q1_cents" integer NOT NULL,
	"q2_cents" integer NOT NULL,
	"q3_cents" integer NOT NULL,
	"q4_cents" integer NOT NULL,
	"notice_date" date,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_prepayment_notices_year_check" CHECK ("tax_prepayment_notices"."tax_year" between 2020 and 2100),
	CONSTRAINT "tax_prepayment_notices_amounts_check" CHECK ("tax_prepayment_notices"."q1_cents" >= 0 and "tax_prepayment_notices"."q2_cents" >= 0 and "tax_prepayment_notices"."q3_cents" >= 0 and "tax_prepayment_notices"."q4_cents" >= 0)
);
--> statement-breakpoint
ALTER TABLE "tax_prepayment_notices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tax_reserve_settings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"enabled" boolean NOT NULL,
	"rate_bp" integer,
	"valid_from" date NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_reserve_settings_rate_check" CHECK ("tax_reserve_settings"."rate_bp" is null or ("tax_reserve_settings"."rate_bp" is not null and "tax_reserve_settings"."rate_bp" between 0 and 10000)),
	CONSTRAINT "tax_reserve_settings_enabled_check" CHECK (not "tax_reserve_settings"."enabled" or "tax_reserve_settings"."rate_bp" is not null)
);
--> statement-breakpoint
ALTER TABLE "tax_reserve_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tax_prepayment_notices" ADD CONSTRAINT "tax_prepayment_notices_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_prepayment_notices" ADD CONSTRAINT "tax_prepayment_notices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_reserve_settings" ADD CONSTRAINT "tax_reserve_settings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_reserve_settings" ADD CONSTRAINT "tax_reserve_settings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tax_prepayment_notices_workspace_year_idx" ON "tax_prepayment_notices" USING btree ("workspace_id","tax_year","created_at");--> statement-breakpoint
CREATE INDEX "tax_reserve_settings_workspace_idx" ON "tax_reserve_settings" USING btree ("workspace_id","valid_from","created_at");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "tax_prepayment_notices" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "tax_reserve_settings" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);