CREATE TABLE "mail_accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"is_default" boolean DEFAULT true NOT NULL,
	"from_name" text NOT NULL,
	"from_email" text NOT NULL,
	"smtp_host" text NOT NULL,
	"smtp_port" integer NOT NULL,
	"smtp_security" text NOT NULL,
	"smtp_username" text NOT NULL,
	"smtp_secret_enc" text NOT NULL,
	"smtp_key_version" integer NOT NULL,
	"imap_host" text,
	"imap_port" integer,
	"imap_security" text,
	"imap_username" text,
	"imap_secret_enc" text,
	"imap_key_version" integer,
	"sent_folder" text,
	"bcc_self" boolean DEFAULT false NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mail_accounts_smtp_port_check" CHECK ("mail_accounts"."smtp_port" between 1 and 65535),
	CONSTRAINT "mail_accounts_smtp_security_check" CHECK ("mail_accounts"."smtp_security" in ('tls', 'starttls', 'none')),
	CONSTRAINT "mail_accounts_smtp_key_check" CHECK ("mail_accounts"."smtp_key_version" >= 1),
	CONSTRAINT "mail_accounts_from_email_check" CHECK ("mail_accounts"."from_email" ~ '^[^@[:space:]]+@[^@[:space:]]+$'),
	CONSTRAINT "mail_accounts_one_line_check" CHECK ("mail_accounts"."from_name" !~ '[[:cntrl:]]' and "mail_accounts"."smtp_host" !~ '[[:cntrl:][:space:]]'
        and ("mail_accounts"."imap_host" is null or "mail_accounts"."imap_host" !~ '[[:cntrl:][:space:]]')
        and ("mail_accounts"."sent_folder" is null or "mail_accounts"."sent_folder" !~ '[[:cntrl:]]')),
	CONSTRAINT "mail_accounts_imap_check" CHECK (("mail_accounts"."imap_host" is null and "mail_accounts"."imap_port" is null and "mail_accounts"."imap_security" is null
            and "mail_accounts"."imap_username" is null and "mail_accounts"."imap_secret_enc" is null
            and "mail_accounts"."imap_key_version" is null and "mail_accounts"."sent_folder" is null)
        or ("mail_accounts"."imap_host" is not null and "mail_accounts"."imap_port" is not null
            and "mail_accounts"."imap_security" is not null and "mail_accounts"."imap_username" is not null
            and "mail_accounts"."imap_secret_enc" is not null and "mail_accounts"."imap_key_version" is not null
            and "mail_accounts"."sent_folder" is not null
            and "mail_accounts"."imap_port" between 1 and 65535 and "mail_accounts"."imap_key_version" >= 1
            and "mail_accounts"."imap_security" in ('tls', 'starttls', 'none')))
);
--> statement-breakpoint
ALTER TABLE "mail_accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mail_messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"resend_of_id" uuid,
	"status" text DEFAULT 'queued' NOT NULL,
	"from_name" text NOT NULL,
	"from_email" text NOT NULL,
	"to_addresses" text[] NOT NULL,
	"cc_addresses" text[] DEFAULT '{}'::text[] NOT NULL,
	"bcc_addresses" text[] DEFAULT '{}'::text[] NOT NULL,
	"subject" text NOT NULL,
	"body_text" text NOT NULL,
	"attachment_file_id" uuid NOT NULL,
	"attachment_name" text NOT NULL,
	"attachment_size_bytes" bigint NOT NULL,
	"attachment_sha256" text NOT NULL,
	"message_id_header" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"last_failure_kind" text,
	"last_failure_detail" text,
	"sent_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"archive_state" text,
	"retention_class" text DEFAULT 'business_letter' NOT NULL,
	"retain_until" date,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mail_messages_status_check" CHECK ("mail_messages"."status" in ('queued', 'sent', 'failed')),
	CONSTRAINT "mail_messages_entity_type_check" CHECK ("mail_messages"."entity_type" in ('invoice')),
	CONSTRAINT "mail_messages_recipients_check" CHECK (cardinality("mail_messages"."to_addresses") >= 1
        and cardinality("mail_messages"."to_addresses") + cardinality("mail_messages"."cc_addresses")
            + cardinality("mail_messages"."bcc_addresses") <= 10
        and array_position("mail_messages"."to_addresses", null) is null
        and array_position("mail_messages"."cc_addresses", null) is null
        and array_position("mail_messages"."bcc_addresses", null) is null),
	CONSTRAINT "mail_messages_one_line_check" CHECK ("mail_messages"."subject" !~ '[[:cntrl:]]' and "mail_messages"."from_name" !~ '[[:cntrl:]]'
        and "mail_messages"."from_email" !~ '[[:cntrl:][:space:]]'
        and array_to_string("mail_messages"."to_addresses" || "mail_messages"."cc_addresses" || "mail_messages"."bcc_addresses", ',')
            !~ '[[:cntrl:][:space:]]'
        and "mail_messages"."attachment_name" !~ '[[:cntrl:]]'),
	CONSTRAINT "mail_messages_sha256_check" CHECK ("mail_messages"."attachment_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "mail_messages_size_check" CHECK ("mail_messages"."attachment_size_bytes" >= 0),
	CONSTRAINT "mail_messages_attempts_check" CHECK ("mail_messages"."attempts" between 0 and 6),
	CONSTRAINT "mail_messages_failure_kind_check" CHECK ("mail_messages"."last_failure_kind" is null or "mail_messages"."last_failure_kind" in ('host_not_found', 'host_not_allowed', 'port_not_allowed', 'insecure_connection', 'timeout', 'connection_failed', 'tls_failed', 'auth_failed', 'recipient_rejected', 'message_rejected', 'folder_failed', 'secret_unreadable', 'attachment_changed', 'not_available', 'unknown')),
	CONSTRAINT "mail_messages_failure_detail_check" CHECK ("mail_messages"."last_failure_detail" is null
        or ("mail_messages"."last_failure_kind" is not null and char_length("mail_messages"."last_failure_detail") <= 300)),
	CONSTRAINT "mail_messages_archive_check" CHECK ("mail_messages"."archive_state" is null or "mail_messages"."archive_state" in ('stored', 'failed', 'skipped')),
	CONSTRAINT "mail_messages_resend_check" CHECK ("mail_messages"."resend_of_id" is null or "mail_messages"."resend_of_id" <> "mail_messages"."id"),
	CONSTRAINT "mail_messages_state_check" CHECK (("mail_messages"."status" = 'queued' and "mail_messages"."sent_at" is null and "mail_messages"."failed_at" is null
            and "mail_messages"."archive_state" is null and "mail_messages"."retain_until" is null)
        or ("mail_messages"."status" = 'sent' and "mail_messages"."sent_at" is not null and "mail_messages"."failed_at" is null
            and "mail_messages"."archive_state" is not null and "mail_messages"."retain_until" is not null
            and "mail_messages"."next_attempt_at" is null and "mail_messages"."attempts" >= 1)
        or ("mail_messages"."status" = 'failed' and "mail_messages"."failed_at" is not null and "mail_messages"."sent_at" is null
            and "mail_messages"."archive_state" is null and "mail_messages"."last_failure_kind" is not null
            and "mail_messages"."next_attempt_at" is null))
);
--> statement-breakpoint
ALTER TABLE "mail_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mail_accounts" ADD CONSTRAINT "mail_accounts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_messages" ADD CONSTRAINT "mail_messages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_messages" ADD CONSTRAINT "mail_messages_account_id_mail_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."mail_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_messages" ADD CONSTRAINT "mail_messages_resend_of_id_mail_messages_id_fk" FOREIGN KEY ("resend_of_id") REFERENCES "public"."mail_messages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_messages" ADD CONSTRAINT "mail_messages_attachment_file_id_files_id_fk" FOREIGN KEY ("attachment_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_messages" ADD CONSTRAINT "mail_messages_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mail_accounts_workspace_default_unique" ON "mail_accounts" USING btree ("workspace_id") WHERE "mail_accounts"."is_default";--> statement-breakpoint
CREATE INDEX "mail_accounts_workspace_idx" ON "mail_accounts" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "mail_messages_workspace_entity_idx" ON "mail_messages" USING btree ("workspace_id","entity_type","entity_id","created_at");--> statement-breakpoint
CREATE INDEX "mail_messages_workspace_status_idx" ON "mail_messages" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE INDEX "mail_messages_account_idx" ON "mail_messages" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "mail_messages_resend_of_idx" ON "mail_messages" USING btree ("resend_of_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mail_messages_message_id_unique" ON "mail_messages" USING btree ("workspace_id","message_id_header");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "mail_accounts" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "mail_messages" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);