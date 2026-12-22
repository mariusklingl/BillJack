CREATE TABLE "export_jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"year" integer,
	"status" text DEFAULT 'queued' NOT NULL,
	"failure" text,
	"requested_by" uuid,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"file_id" uuid,
	"size_bytes" bigint,
	"sha256" text,
	"table_count" integer,
	"row_count" integer,
	"file_count" integer,
	"ticket_hash" text,
	"ticket_session_id" uuid,
	"ticket_expires_at" timestamp with time zone,
	"downloaded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "export_jobs_kind_check" CHECK ("export_jobs"."kind" in ('full', 'tax_year')),
	CONSTRAINT "export_jobs_status_check" CHECK ("export_jobs"."status" in ('queued', 'running', 'done', 'failed')),
	CONSTRAINT "export_jobs_failure_check" CHECK (("export_jobs"."status" = 'failed') = ("export_jobs"."failure" is not null)
        and ("export_jobs"."failure" is null or "export_jobs"."failure" in ('build_failed', 'too_large'))),
	CONSTRAINT "export_jobs_year_check" CHECK (("export_jobs"."kind" = 'tax_year' and "export_jobs"."year" is not null and "export_jobs"."year" between 2000 and 2100)
        or ("export_jobs"."kind" = 'full' and "export_jobs"."year" is null)),
	CONSTRAINT "export_jobs_done_check" CHECK (("export_jobs"."status" = 'done'
          and "export_jobs"."file_id" is not null and "export_jobs"."size_bytes" is not null and "export_jobs"."size_bytes" >= 0
          and "export_jobs"."sha256" is not null and "export_jobs"."sha256" ~ '^[0-9a-f]{64}$'
          and "export_jobs"."table_count" is not null and "export_jobs"."row_count" is not null
          and "export_jobs"."file_count" is not null and "export_jobs"."finished_at" is not null
          and "export_jobs"."expires_at" is not null)
        or ("export_jobs"."status" <> 'done'
          and "export_jobs"."file_id" is null and "export_jobs"."size_bytes" is null and "export_jobs"."sha256" is null
          and "export_jobs"."table_count" is null and "export_jobs"."row_count" is null and "export_jobs"."file_count" is null)),
	CONSTRAINT "export_jobs_ticket_check" CHECK (("export_jobs"."ticket_hash" is null and "export_jobs"."ticket_session_id" is null and "export_jobs"."ticket_expires_at" is null)
        or ("export_jobs"."ticket_hash" is not null and "export_jobs"."ticket_hash" ~ '^[0-9a-f]{64}$'
            and "export_jobs"."ticket_session_id" is not null and "export_jobs"."ticket_expires_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "export_jobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "import_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"file_id" uuid,
	"mapping" jsonb,
	"rows_total" integer NOT NULL,
	"created_count" integer NOT NULL,
	"duplicate_count" integer NOT NULL,
	"invalid_count" integer NOT NULL,
	"sum_cents" bigint,
	"report" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "import_runs_kind_check" CHECK ("import_runs"."kind" in ('contacts', 'products', 'legacy_invoice', 'number_sequence')),
	CONSTRAINT "import_runs_counts_check" CHECK ("import_runs"."rows_total" >= 0 and "import_runs"."created_count" >= 0 and "import_runs"."duplicate_count" >= 0
        and "import_runs"."invalid_count" >= 0
        and "import_runs"."created_count" + "import_runs"."duplicate_count" + "import_runs"."invalid_count" = "import_runs"."rows_total")
);
--> statement-breakpoint
ALTER TABLE "import_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_runs" ADD CONSTRAINT "import_runs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_runs" ADD CONSTRAINT "import_runs_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_runs" ADD CONSTRAINT "import_runs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "export_jobs_workspace_created_idx" ON "export_jobs" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "export_jobs_ticket_unique" ON "export_jobs" USING btree ("ticket_hash");--> statement-breakpoint
CREATE INDEX "import_runs_workspace_created_idx" ON "import_runs" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "export_jobs" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "import_runs" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);