CREATE TABLE "recurring_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"period_start" date NOT NULL,
	"service_period_start" date,
	"service_period_end" date,
	"status" text DEFAULT 'due' NOT NULL,
	"outcome" text,
	"issue" text,
	"error_code" text,
	"caught_up" boolean DEFAULT false NOT NULL,
	"trigger" text NOT NULL,
	"invoice_id" uuid,
	"mail_message_id" uuid,
	"completed_at" timestamp with time zone,
	"acknowledged_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recurring_runs_status_check" CHECK ("recurring_runs"."status" in ('due', 'created', 'failed', 'skipped')),
	CONSTRAINT "recurring_runs_outcome_check" CHECK ("recurring_runs"."outcome" is null or "recurring_runs"."outcome" in ('draft', 'finalized', 'queued')),
	CONSTRAINT "recurring_runs_issue_check" CHECK ("recurring_runs"."issue" is null or "recurring_runs"."issue" in ('finalize_blocked', 'send_blocked')),
	CONSTRAINT "recurring_runs_trigger_check" CHECK ("recurring_runs"."trigger" in ('schedule', 'manual')),
	CONSTRAINT "recurring_runs_error_code_check" CHECK ("recurring_runs"."error_code" is null or "recurring_runs"."error_code" ~ '^[A-Z][A-Z0-9_]{0,63}$'),
	CONSTRAINT "recurring_runs_period_check" CHECK (("recurring_runs"."service_period_start" is null and "recurring_runs"."service_period_end" is null)
        or ("recurring_runs"."service_period_start" is not null and "recurring_runs"."service_period_end" is not null
            and "recurring_runs"."service_period_start" <= "recurring_runs"."service_period_end")),
	CONSTRAINT "recurring_runs_state_check" CHECK (("recurring_runs"."status" = 'due' and "recurring_runs"."outcome" is null and "recurring_runs"."issue" is null
            and "recurring_runs"."error_code" is null and "recurring_runs"."invoice_id" is null and "recurring_runs"."mail_message_id" is null
            and "recurring_runs"."completed_at" is null)
        or ("recurring_runs"."status" = 'created' and "recurring_runs"."outcome" is not null and "recurring_runs"."completed_at" is not null
            and (("recurring_runs"."issue" is null and "recurring_runs"."error_code" is null)
                 or ("recurring_runs"."issue" is not null and "recurring_runs"."error_code" is not null)))
        or ("recurring_runs"."status" = 'failed' and "recurring_runs"."error_code" is not null and "recurring_runs"."outcome" is null
            and "recurring_runs"."issue" is null and "recurring_runs"."invoice_id" is null and "recurring_runs"."mail_message_id" is null
            and "recurring_runs"."completed_at" is not null)
        or ("recurring_runs"."status" = 'skipped' and "recurring_runs"."outcome" is null and "recurring_runs"."issue" is null
            and "recurring_runs"."invoice_id" is null and "recurring_runs"."mail_message_id" is null
            and "recurring_runs"."completed_at" is not null)),
	CONSTRAINT "recurring_runs_mail_check" CHECK (("recurring_runs"."mail_message_id" is null and ("recurring_runs"."outcome" is null or "recurring_runs"."outcome" <> 'queued'))
        or ("recurring_runs"."mail_message_id" is not null and "recurring_runs"."outcome" is not null and "recurring_runs"."outcome" = 'queued'))
);
--> statement-breakpoint
ALTER TABLE "recurring_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "recurring_templates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"content" jsonb NOT NULL,
	"interval_count" integer NOT NULL,
	"interval_unit" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"service_period_rule" text DEFAULT 'calendar_month' NOT NULL,
	"automation" text DEFAULT 'draft' NOT NULL,
	"mail_subject" text,
	"mail_body" text,
	"next_run_date" date,
	"last_period_start" date,
	"gross_cents" bigint NOT NULL,
	"monthly_cents" bigint NOT NULL,
	"search_text" text DEFAULT '' NOT NULL,
	"paused_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recurring_templates_status_check" CHECK ("recurring_templates"."status" in ('active', 'paused', 'ended')),
	CONSTRAINT "recurring_templates_revision_check" CHECK ("recurring_templates"."revision" >= 1),
	CONSTRAINT "recurring_templates_interval_check" CHECK ("recurring_templates"."interval_count" between 1 and 366
        and "recurring_templates"."interval_unit" in ('day', 'week', 'month', 'year')),
	CONSTRAINT "recurring_templates_rule_check" CHECK ("recurring_templates"."service_period_rule" in ('calendar_month', 'run_to_next', 'previous_month', 'none')
        and ("recurring_templates"."service_period_rule" in ('run_to_next', 'none') or "recurring_templates"."interval_unit" in ('month', 'year'))),
	CONSTRAINT "recurring_templates_automation_check" CHECK ("recurring_templates"."automation" in ('remind', 'draft', 'finalize', 'finalize_and_send')),
	CONSTRAINT "recurring_templates_end_check" CHECK ("recurring_templates"."end_date" is null or "recurring_templates"."end_date" >= "recurring_templates"."start_date"),
	CONSTRAINT "recurring_templates_mail_check" CHECK (("recurring_templates"."mail_subject" is null and "recurring_templates"."mail_body" is null)
        or ("recurring_templates"."mail_subject" is not null and "recurring_templates"."mail_body" is not null
            and "recurring_templates"."mail_subject" !~ '[[:cntrl:]]' and char_length("recurring_templates"."mail_subject") between 1 and 200
            and char_length("recurring_templates"."mail_body") between 1 and 5000)),
	CONSTRAINT "recurring_templates_next_check" CHECK ("recurring_templates"."next_run_date" is null
        or ("recurring_templates"."next_run_date" is not null and "recurring_templates"."next_run_date" >= "recurring_templates"."start_date"
            and ("recurring_templates"."end_date" is null or "recurring_templates"."next_run_date" <= "recurring_templates"."end_date"))),
	CONSTRAINT "recurring_templates_state_check" CHECK (("recurring_templates"."status" = 'active' and "recurring_templates"."paused_at" is null and "recurring_templates"."ended_at" is null
            and ("recurring_templates"."next_run_date" is not null or "recurring_templates"."end_date" is not null))
        or ("recurring_templates"."status" = 'paused' and "recurring_templates"."paused_at" is not null and "recurring_templates"."ended_at" is null)
        or ("recurring_templates"."status" = 'ended' and "recurring_templates"."ended_at" is not null and "recurring_templates"."next_run_date" is null))
);
--> statement-breakpoint
ALTER TABLE "recurring_templates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "recurring_runs" ADD CONSTRAINT "recurring_runs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_runs" ADD CONSTRAINT "recurring_runs_template_id_recurring_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."recurring_templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_runs" ADD CONSTRAINT "recurring_runs_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_runs" ADD CONSTRAINT "recurring_runs_mail_message_id_mail_messages_id_fk" FOREIGN KEY ("mail_message_id") REFERENCES "public"."mail_messages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_runs" ADD CONSTRAINT "recurring_runs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_templates" ADD CONSTRAINT "recurring_templates_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_templates" ADD CONSTRAINT "recurring_templates_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_templates" ADD CONSTRAINT "recurring_templates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "recurring_runs_template_period_unique" ON "recurring_runs" USING btree ("template_id","period_start");--> statement-breakpoint
CREATE INDEX "recurring_runs_workspace_template_idx" ON "recurring_runs" USING btree ("workspace_id","template_id","period_start");--> statement-breakpoint
CREATE INDEX "recurring_runs_workspace_status_idx" ON "recurring_runs" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE INDEX "recurring_runs_invoice_idx" ON "recurring_runs" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "recurring_templates_workspace_status_next_idx" ON "recurring_templates" USING btree ("workspace_id","status","next_run_date","id");--> statement-breakpoint
CREATE INDEX "recurring_templates_workspace_contact_idx" ON "recurring_templates" USING btree ("workspace_id","contact_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "recurring_runs" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "recurring_templates" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);