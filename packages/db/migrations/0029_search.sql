-- Work package 4.4: global search and activities.
-- `pg_trgm` finds similar spellings (typos). It is a trusted extension (PostgreSQL 13+): the
-- migrator role, which owns the database, may create it without superuser rights.
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TABLE "activities" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"contact_id" uuid,
	"kind" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_id" uuid,
	"actor_label" text,
	"source_event_id" uuid NOT NULL,
	"ref" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activities_entity_type_check" CHECK ("activities"."entity_type" in ('contact', 'invoice', 'receipt')),
	CONSTRAINT "activities_kind_check" CHECK ("activities"."kind" in ('contact_created', 'contact_updated', 'contact_archived', 'contact_unarchived', 'document_finalized', 'document_sent', 'document_send_failed', 'payment_allocated', 'payment_released', 'document_paid', 'document_cancelled', 'document_corrected', 'recurring_run')),
	CONSTRAINT "activities_actor_check" CHECK ("activities"."actor_kind" in ('user', 'api_token', 'job')),
	CONSTRAINT "activities_actor_label_check" CHECK ("activities"."actor_label" is null or ("activities"."actor_kind" = 'job' and char_length("activities"."actor_label") between 1 and 120)),
	CONSTRAINT "activities_ref_check" CHECK (jsonb_typeof("activities"."ref") = 'object')
);
--> statement-breakpoint
ALTER TABLE "activities" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "search_documents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"title" text NOT NULL,
	"subtitle" text,
	"document_date" date,
	"amount_cents" bigint,
	"status" text,
	"search_text" text NOT NULL,
	"search_vector" "tsvector" GENERATED ALWAYS AS (to_tsvector('german'::regconfig, search_text)) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "search_documents_type_check" CHECK ("search_documents"."entity_type" in ('contact', 'product', 'invoice', 'correction', 'receipt', 'transaction')),
	CONSTRAINT "search_documents_text_check" CHECK (char_length("search_documents"."title") between 1 and 300 and char_length("search_documents"."search_text") <= 2000)
);
--> statement-breakpoint
ALTER TABLE "search_documents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_documents" ADD CONSTRAINT "search_documents_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "activities_source_unique" ON "activities" USING btree ("workspace_id","source_event_id","entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "activities_entity_idx" ON "activities" USING btree ("workspace_id","entity_type","entity_id","occurred_at","id");--> statement-breakpoint
CREATE INDEX "activities_contact_idx" ON "activities" USING btree ("workspace_id","contact_id","occurred_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "search_documents_entity_unique" ON "search_documents" USING btree ("workspace_id","entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "search_documents_vector_idx" ON "search_documents" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "search_documents_trgm_idx" ON "search_documents" USING gin ("search_text" gin_trgm_ops);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "activities" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "search_documents" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);