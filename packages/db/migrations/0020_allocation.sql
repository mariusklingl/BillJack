CREATE TABLE "allocation_rules" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"priority" integer DEFAULT 100 NOT NULL,
	"conditions" jsonb NOT NULL,
	"action" jsonb NOT NULL,
	"auto_apply" boolean DEFAULT false NOT NULL,
	"hit_count" integer DEFAULT 0 NOT NULL,
	"last_hit_at" timestamp with time zone,
	"active" boolean DEFAULT true NOT NULL,
	"archived_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "allocation_rules_priority_check" CHECK ("allocation_rules"."priority" between 0 and 1000),
	CONSTRAINT "allocation_rules_hit_count_check" CHECK ("allocation_rules"."hit_count" >= 0),
	CONSTRAINT "allocation_rules_json_check" CHECK (jsonb_typeof("allocation_rules"."conditions") = 'object' and jsonb_typeof("allocation_rules"."action") = 'object'),
	CONSTRAINT "allocation_rules_auto_apply_check" CHECK (not "allocation_rules"."auto_apply" or ("allocation_rules"."action" ->> 'kind') = 'direct')
);
--> statement-breakpoint
ALTER TABLE "allocation_rules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "allocations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"transaction_id" uuid,
	"account_id" uuid,
	"target_type" text NOT NULL,
	"invoice_id" uuid,
	"receipt_id" uuid,
	"category_id" uuid,
	"amount_cents" bigint NOT NULL,
	"kind" text NOT NULL,
	"recognized_on" date NOT NULL,
	"recognized_reason" text,
	"source" text DEFAULT 'manual' NOT NULL,
	"rule_id" uuid,
	"suggestion_id" uuid,
	"reverses_allocation_id" uuid,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "allocations_target_type_check" CHECK ("allocations"."target_type" in ('invoice', 'receipt', 'category')),
	CONSTRAINT "allocations_kind_check" CHECK ("allocations"."kind" in ('payment', 'refund', 'writeoff', 'discount', 'direct', 'depreciation')),
	CONSTRAINT "allocations_source_check" CHECK ("allocations"."source" in ('manual', 'rule', 'suggestion', 'receipt_payment')),
	CONSTRAINT "allocations_target_check" CHECK (("allocations"."target_type" = 'invoice' and "allocations"."invoice_id" is not null and "allocations"."receipt_id" is null and "allocations"."category_id" is null)
        or ("allocations"."target_type" = 'receipt' and "allocations"."receipt_id" is not null and "allocations"."invoice_id" is null and "allocations"."category_id" is null)
        or ("allocations"."target_type" = 'category' and "allocations"."category_id" is not null and "allocations"."invoice_id" is null and "allocations"."receipt_id" is null)),
	CONSTRAINT "allocations_kind_target_check" CHECK (("allocations"."kind" in ('payment', 'refund') and "allocations"."target_type" in ('invoice', 'receipt') and "allocations"."transaction_id" is not null)
        or ("allocations"."kind" = 'writeoff' and "allocations"."target_type" in ('invoice', 'receipt') and "allocations"."transaction_id" is null)
        or ("allocations"."kind" = 'discount' and "allocations"."target_type" = 'invoice' and "allocations"."transaction_id" is null)
        or ("allocations"."kind" = 'direct' and "allocations"."target_type" = 'category' and "allocations"."transaction_id" is not null)
        or ("allocations"."kind" = 'depreciation' and "allocations"."target_type" = 'category' and "allocations"."transaction_id" is null)),
	CONSTRAINT "allocations_account_check" CHECK (("allocations"."transaction_id" is null) = ("allocations"."account_id" is null)),
	CONSTRAINT "allocations_amount_check" CHECK ("allocations"."amount_cents" <> 0),
	CONSTRAINT "allocations_reason_check" CHECK ("allocations"."recognized_reason" is null or length("allocations"."recognized_reason") between 1 and 500),
	CONSTRAINT "allocations_source_ref_check" CHECK (("allocations"."source" <> 'rule' or "allocations"."rule_id" is not null)
        and ("allocations"."source" <> 'suggestion' or "allocations"."suggestion_id" is not null)),
	CONSTRAINT "allocations_close_reason_check" CHECK ("allocations"."kind" not in ('writeoff', 'discount') or "allocations"."reverses_allocation_id" is not null
        or ("allocations"."note" is not null and length("allocations"."note") between 1 and 500))
);
--> statement-breakpoint
ALTER TABLE "allocations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "period_locks" (
	"workspace_id" uuid NOT NULL,
	"tax_year" integer NOT NULL,
	"locked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_by" uuid,
	CONSTRAINT "period_locks_pkey" PRIMARY KEY("workspace_id","tax_year"),
	CONSTRAINT "period_locks_year_check" CHECK ("period_locks"."tax_year" between 2000 and 2100)
);
--> statement-breakpoint
ALTER TABLE "period_locks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "suggestions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"capability" text NOT NULL,
	"source" text NOT NULL,
	"confidence" smallint NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"proposal" jsonb NOT NULL,
	"proposal_key" text NOT NULL,
	"reason" jsonb NOT NULL,
	"bulk_confirmable" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"decided_at" timestamp with time zone,
	"decided_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suggestions_capability_check" CHECK ("suggestions"."capability" in ('match', 'categorize')),
	CONSTRAINT "suggestions_source_check" CHECK ("suggestions"."source" ~ '^(rule|model:[a-z0-9][a-z0-9._:-]{0,79})$'),
	CONSTRAINT "suggestions_confidence_check" CHECK ("suggestions"."confidence" between 0 and 100),
	CONSTRAINT "suggestions_subject_type_check" CHECK ("suggestions"."subject_type" in ('transaction')),
	CONSTRAINT "suggestions_status_check" CHECK ("suggestions"."status" in ('open', 'accepted', 'rejected', 'expired')),
	CONSTRAINT "suggestions_json_check" CHECK (jsonb_typeof("suggestions"."proposal") = 'object' and jsonb_typeof("suggestions"."reason") = 'array'),
	CONSTRAINT "suggestions_decided_check" CHECK (("suggestions"."status" = 'open') = ("suggestions"."decided_at" is null))
);
--> statement-breakpoint
ALTER TABLE "suggestions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "allocation_rules" ADD CONSTRAINT "allocation_rules_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocation_rules" ADD CONSTRAINT "allocation_rules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_transaction_id_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."transactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_account_id_payment_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."payment_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_receipt_id_receipts_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."receipts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_rule_id_allocation_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."allocation_rules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_suggestion_id_suggestions_id_fk" FOREIGN KEY ("suggestion_id") REFERENCES "public"."suggestions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_reverses_allocation_id_allocations_id_fk" FOREIGN KEY ("reverses_allocation_id") REFERENCES "public"."allocations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "period_locks" ADD CONSTRAINT "period_locks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "period_locks" ADD CONSTRAINT "period_locks_locked_by_users_id_fk" FOREIGN KEY ("locked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suggestions" ADD CONSTRAINT "suggestions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suggestions" ADD CONSTRAINT "suggestions_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "allocation_rules_workspace_priority_idx" ON "allocation_rules" USING btree ("workspace_id","priority","created_at");--> statement-breakpoint
CREATE INDEX "allocations_workspace_transaction_idx" ON "allocations" USING btree ("workspace_id","transaction_id");--> statement-breakpoint
CREATE INDEX "allocations_workspace_invoice_idx" ON "allocations" USING btree ("workspace_id","invoice_id");--> statement-breakpoint
CREATE INDEX "allocations_workspace_receipt_idx" ON "allocations" USING btree ("workspace_id","receipt_id");--> statement-breakpoint
CREATE INDEX "allocations_workspace_recognized_idx" ON "allocations" USING btree ("workspace_id","recognized_on");--> statement-breakpoint
CREATE UNIQUE INDEX "allocations_reverses_unique" ON "allocations" USING btree ("reverses_allocation_id") WHERE "allocations"."reverses_allocation_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "allocations_receipt_payment_unique" ON "allocations" USING btree ("receipt_id") WHERE "allocations"."source" = 'receipt_payment' and "allocations"."reverses_allocation_id" is null;--> statement-breakpoint
CREATE INDEX "suggestions_workspace_subject_idx" ON "suggestions" USING btree ("workspace_id","subject_type","subject_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "suggestions_open_proposal_unique" ON "suggestions" USING btree ("workspace_id","subject_type","subject_id","capability","proposal_key") WHERE "suggestions"."status" = 'open';--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "allocation_rules" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "allocations" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "period_locks" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "suggestions" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);