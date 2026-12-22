CREATE TABLE "ai_calls" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"subject_type" text,
	"subject_id" uuid,
	"status" text NOT NULL,
	"failure_kind" text,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"duration_ms" integer NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_calls_purpose_check" CHECK ("ai_calls"."purpose" in ('receipt_extraction', 'categorization', 'match_assist', 'text_draft', 'connection_test')),
	CONSTRAINT "ai_calls_provider_check" CHECK ("ai_calls"."provider" in ('anthropic')),
	CONSTRAINT "ai_calls_model_check" CHECK ("ai_calls"."model" in ('claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5')),
	CONSTRAINT "ai_calls_status_check" CHECK ("ai_calls"."status" in ('ok', 'refused', 'truncated', 'invalid', 'failed')),
	CONSTRAINT "ai_calls_failure_check" CHECK (("ai_calls"."status" = 'failed' and "ai_calls"."failure_kind" is not null
            and "ai_calls"."failure_kind" in ('key_missing', 'secret_unreadable', 'auth_failed', 'permission_denied', 'model_not_found', 'rate_limited', 'overloaded', 'unavailable', 'timeout', 'host_not_found', 'host_not_allowed', 'response_too_large', 'bad_request', 'refused', 'truncated', 'invalid_response', 'unknown'))
        or ("ai_calls"."status" <> 'failed' and "ai_calls"."failure_kind" is null)),
	CONSTRAINT "ai_calls_subject_check" CHECK (("ai_calls"."subject_type" is null and "ai_calls"."subject_id" is null)
        or ("ai_calls"."subject_type" is not null and "ai_calls"."subject_id" is not null
            and "ai_calls"."subject_type" in ('receipt', 'transaction'))),
	CONSTRAINT "ai_calls_counts_check" CHECK ("ai_calls"."input_tokens" >= 0 and "ai_calls"."output_tokens" >= 0 and "ai_calls"."duration_ms" >= 0)
);
--> statement-breakpoint
ALTER TABLE "ai_calls" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ai_settings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"provider" text DEFAULT 'anthropic' NOT NULL,
	"model" text NOT NULL,
	"base_url" text,
	"api_key_enc" text,
	"api_key_key_version" integer,
	"api_key_last4" text,
	"enabled_capabilities" text[] DEFAULT '{}'::text[] NOT NULL,
	"consent_target" text,
	"consent_given_at" timestamp with time zone,
	"consent_given_by" uuid,
	"monthly_call_limit" integer NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_settings_provider_check" CHECK ("ai_settings"."provider" in ('anthropic')),
	CONSTRAINT "ai_settings_model_check" CHECK ("ai_settings"."model" in ('claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5')),
	CONSTRAINT "ai_settings_base_url_check" CHECK ("ai_settings"."base_url" is null
        or ("ai_settings"."base_url" ~ '^https://[^[:space:][:cntrl:]@?#]+$' and char_length("ai_settings"."base_url") <= 300)),
	CONSTRAINT "ai_settings_key_check" CHECK (("ai_settings"."api_key_enc" is null and "ai_settings"."api_key_key_version" is null and "ai_settings"."api_key_last4" is null)
        or ("ai_settings"."api_key_enc" is not null and "ai_settings"."api_key_key_version" is not null
            and "ai_settings"."api_key_last4" is not null and "ai_settings"."api_key_key_version" >= 1
            and char_length("ai_settings"."api_key_last4") = 4 and "ai_settings"."api_key_enc" <> '')),
	CONSTRAINT "ai_settings_capabilities_check" CHECK ("ai_settings"."enabled_capabilities" <@ array['receipt_extraction', 'categorization', 'match_assist', 'text_draft']::text[]
        and array_position("ai_settings"."enabled_capabilities", null) is null),
	CONSTRAINT "ai_settings_consent_check" CHECK (("ai_settings"."consent_target" is null and "ai_settings"."consent_given_at" is null and "ai_settings"."consent_given_by" is null)
        or ("ai_settings"."consent_target" is not null and "ai_settings"."consent_given_at" is not null)),
	CONSTRAINT "ai_settings_limit_check" CHECK ("ai_settings"."monthly_call_limit" between 0 and 100000)
);
--> statement-breakpoint
ALTER TABLE "ai_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ai_suggestions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"capability" text NOT NULL,
	"source" text NOT NULL,
	"call_id" uuid,
	"subject_type" text,
	"subject_id" uuid,
	"proposal" jsonb NOT NULL,
	"field_confidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"confidence" text NOT NULL,
	"reason" text,
	"status" text DEFAULT 'open' NOT NULL,
	"decided_at" timestamp with time zone,
	"decided_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_suggestions_capability_check" CHECK ("ai_suggestions"."capability" in ('receipt_extraction', 'categorization', 'match_assist', 'text_draft')),
	CONSTRAINT "ai_suggestions_source_check" CHECK ("ai_suggestions"."source" ~ '^(rule|model:[a-z0-9._-]{1,100})$'),
	CONSTRAINT "ai_suggestions_confidence_check" CHECK ("ai_suggestions"."confidence" in ('certain', 'likely')),
	CONSTRAINT "ai_suggestions_subject_check" CHECK (("ai_suggestions"."subject_type" is null and "ai_suggestions"."subject_id" is null)
        or ("ai_suggestions"."subject_type" is not null and "ai_suggestions"."subject_id" is not null
            and "ai_suggestions"."subject_type" in ('receipt', 'transaction'))),
	CONSTRAINT "ai_suggestions_json_check" CHECK (jsonb_typeof("ai_suggestions"."proposal") = 'object' and jsonb_typeof("ai_suggestions"."field_confidence") = 'object'),
	CONSTRAINT "ai_suggestions_reason_check" CHECK ("ai_suggestions"."reason" is null or (char_length("ai_suggestions"."reason") between 1 and 500
        and "ai_suggestions"."reason" !~ '[[:cntrl:]]')),
	CONSTRAINT "ai_suggestions_state_check" CHECK (("ai_suggestions"."status" = 'open' and "ai_suggestions"."decided_at" is null and "ai_suggestions"."decided_by" is null)
        or ("ai_suggestions"."status" in ('accepted', 'rejected') and "ai_suggestions"."decided_at" is not null
            and "ai_suggestions"."decided_by" is not null)
        or ("ai_suggestions"."status" = 'superseded' and "ai_suggestions"."decided_at" is not null and "ai_suggestions"."decided_by" is null))
);
--> statement-breakpoint
ALTER TABLE "ai_suggestions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_settings" ADD CONSTRAINT "ai_settings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_settings" ADD CONSTRAINT "ai_settings_consent_given_by_users_id_fk" FOREIGN KEY ("consent_given_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_suggestions" ADD CONSTRAINT "ai_suggestions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_suggestions" ADD CONSTRAINT "ai_suggestions_call_id_ai_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."ai_calls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_suggestions" ADD CONSTRAINT "ai_suggestions_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_calls_workspace_occurred_idx" ON "ai_calls" USING btree ("workspace_id","occurred_at");--> statement-breakpoint
CREATE INDEX "ai_calls_workspace_subject_idx" ON "ai_calls" USING btree ("workspace_id","subject_type","subject_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_settings_workspace_unique" ON "ai_settings" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "ai_suggestions_workspace_subject_idx" ON "ai_suggestions" USING btree ("workspace_id","subject_type","subject_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_suggestions_call_idx" ON "ai_suggestions" USING btree ("call_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_suggestions_open_unique" ON "ai_suggestions" USING btree ("workspace_id","capability","subject_type","subject_id") WHERE "ai_suggestions"."status" = 'open' and "ai_suggestions"."subject_id" is not null;--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "ai_calls" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "ai_settings" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "ai_suggestions" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);