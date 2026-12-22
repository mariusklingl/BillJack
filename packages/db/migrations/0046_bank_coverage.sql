CREATE TABLE "bank_coverage_confirmations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"from_date" date NOT NULL,
	"to_date" date NOT NULL,
	"kind" text NOT NULL,
	"withdraws_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_coverage_confirmations_kind_check" CHECK ("bank_coverage_confirmations"."kind" in ('confirmed', 'withdrawn')),
	CONSTRAINT "bank_coverage_confirmations_range_check" CHECK ("bank_coverage_confirmations"."from_date" <= "bank_coverage_confirmations"."to_date"
        and "bank_coverage_confirmations"."to_date" - "bank_coverage_confirmations"."from_date" < 366),
	CONSTRAINT "bank_coverage_confirmations_withdraws_check" CHECK (("bank_coverage_confirmations"."kind" = 'confirmed' and "bank_coverage_confirmations"."withdraws_id" is null)
        or ("bank_coverage_confirmations"."kind" = 'withdrawn' and "bank_coverage_confirmations"."withdraws_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "bank_coverage_confirmations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bank_coverage_confirmations" ADD CONSTRAINT "bank_coverage_confirmations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_coverage_confirmations" ADD CONSTRAINT "bank_coverage_confirmations_account_id_payment_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."payment_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_coverage_confirmations" ADD CONSTRAINT "bank_coverage_confirmations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_coverage_confirmations" ADD CONSTRAINT "bank_coverage_confirmations_withdraws_fk" FOREIGN KEY ("withdraws_id") REFERENCES "public"."bank_coverage_confirmations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bank_coverage_confirmations_workspace_account_idx" ON "bank_coverage_confirmations" USING btree ("workspace_id","account_id","from_date");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_coverage_confirmations_withdraws_unique" ON "bank_coverage_confirmations" USING btree ("withdraws_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "bank_coverage_confirmations" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);