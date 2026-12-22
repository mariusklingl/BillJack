CREATE TABLE "digest_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"period" text NOT NULL,
	"status" text NOT NULL,
	"failure" text,
	"points" integer,
	"attempts" integer DEFAULT 1 NOT NULL,
	"ran_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "digest_runs_status_check" CHECK ("digest_runs"."status" in ('sent', 'skipped_empty', 'failed')),
	CONSTRAINT "digest_runs_period_check" CHECK ("digest_runs"."period" ~ '^[0-9]{4}-(W(0[1-9]|[1-4][0-9]|5[0-3])|(0[1-9]|1[0-2]))$'),
	CONSTRAINT "digest_runs_attempts_check" CHECK ("digest_runs"."attempts" between 1 and 3),
	CONSTRAINT "digest_runs_failure_check" CHECK (("digest_runs"."status" = 'failed' and "digest_runs"."failure" is not null and "digest_runs"."failure" in ('mail_unavailable', 'delivery_failed'))
        or ("digest_runs"."status" <> 'failed' and "digest_runs"."failure" is null)),
	CONSTRAINT "digest_runs_points_check" CHECK (("digest_runs"."status" = 'sent' and "digest_runs"."points" is not null and "digest_runs"."points" >= 0)
        or ("digest_runs"."status" = 'skipped_empty' and "digest_runs"."points" is not null and "digest_runs"."points" = 0)
        or ("digest_runs"."status" = 'failed' and ("digest_runs"."points" is null or "digest_runs"."points" >= 0)))
);
--> statement-breakpoint
ALTER TABLE "digest_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "digest_settings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"cadence" text DEFAULT 'weekly' NOT NULL,
	"weekday" smallint DEFAULT 1 NOT NULL,
	"with_amounts" boolean DEFAULT false NOT NULL,
	"send_empty" boolean DEFAULT false NOT NULL,
	"last_probe_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "digest_settings_weekday_check" CHECK ("digest_settings"."weekday" between 1 and 7),
	CONSTRAINT "digest_settings_cadence_check" CHECK ("digest_settings"."cadence" in ('weekly', 'monthly'))
);
--> statement-breakpoint
ALTER TABLE "digest_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "digest_runs" ADD CONSTRAINT "digest_runs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "digest_runs" ADD CONSTRAINT "digest_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "digest_settings" ADD CONSTRAINT "digest_settings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "digest_settings" ADD CONSTRAINT "digest_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "digest_runs_period_unique" ON "digest_runs" USING btree ("workspace_id","user_id","period");--> statement-breakpoint
CREATE INDEX "digest_runs_workspace_status_idx" ON "digest_runs" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "digest_settings_person_unique" ON "digest_settings" USING btree ("workspace_id","user_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "digest_runs" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "digest_settings" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);