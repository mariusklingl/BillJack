CREATE TABLE "euer_snapshots" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"tax_year" integer NOT NULL,
	"generated_at" timestamp with time zone NOT NULL,
	"payload" jsonb NOT NULL,
	"payload_sha256" text NOT NULL,
	"pdf_file_id" uuid NOT NULL,
	"note" text,
	"created_by" uuid,
	"retention_class" text DEFAULT 'euer' NOT NULL,
	"retain_until" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "euer_snapshots_year_check" CHECK ("euer_snapshots"."tax_year" between 2000 and 2100),
	CONSTRAINT "euer_snapshots_payload_check" CHECK (jsonb_typeof("euer_snapshots"."payload") = 'object'),
	CONSTRAINT "euer_snapshots_sha_check" CHECK ("euer_snapshots"."payload_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "euer_snapshots_note_check" CHECK ("euer_snapshots"."note" is null or length("euer_snapshots"."note") between 1 and 1000),
	CONSTRAINT "euer_snapshots_retention_check" CHECK ("euer_snapshots"."retention_class" = 'euer'),
	CONSTRAINT "euer_snapshots_retain_check" CHECK ("euer_snapshots"."retain_until" >= make_date("euer_snapshots"."tax_year" + 10, 12, 31))
);
--> statement-breakpoint
ALTER TABLE "euer_snapshots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "euer_snapshots" ADD CONSTRAINT "euer_snapshots_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "euer_snapshots" ADD CONSTRAINT "euer_snapshots_pdf_file_id_files_id_fk" FOREIGN KEY ("pdf_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "euer_snapshots" ADD CONSTRAINT "euer_snapshots_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "euer_snapshots_workspace_year_unique" ON "euer_snapshots" USING btree ("workspace_id","tax_year");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "euer_snapshots" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);