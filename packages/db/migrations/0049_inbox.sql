CREATE TABLE "inbound_attachments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"file_name" text NOT NULL,
	"declared_type" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"state" text NOT NULL,
	"skip_reason" text,
	"file_id" uuid,
	"receipt_id" uuid,
	"e_invoice_syntax" text,
	"e_invoice_embedded" boolean,
	"findings" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbound_attachments_position_check" CHECK ("inbound_attachments"."position" >= 1),
	CONSTRAINT "inbound_attachments_size_check" CHECK ("inbound_attachments"."size_bytes" >= 0),
	CONSTRAINT "inbound_attachments_text_check" CHECK (char_length("inbound_attachments"."file_name") between 1 and 200
        and "inbound_attachments"."file_name" !~ '[[:cntrl:]]'
        and char_length("inbound_attachments"."declared_type") between 1 and 100
        and "inbound_attachments"."declared_type" !~ '[[:cntrl:][:space:]]'),
	CONSTRAINT "inbound_attachments_state_check" CHECK ("inbound_attachments"."state" in ('pending', 'draft', 'failed', 'finalized', 'discarded', 'skipped')),
	CONSTRAINT "inbound_attachments_taken_check" CHECK (("inbound_attachments"."skip_reason" is null and "inbound_attachments"."file_id" is not null and "inbound_attachments"."state" <> 'skipped')
        or ("inbound_attachments"."skip_reason" is not null and "inbound_attachments"."file_id" is null
            and "inbound_attachments"."skip_reason" in ('too_many_attachments', 'too_large', 'run_limit', 'archive', 'type_not_supported', 'content_not_allowed', 'empty', 'too_deep')
            and "inbound_attachments"."state" in ('skipped', 'discarded'))),
	CONSTRAINT "inbound_attachments_receipt_check" CHECK (("inbound_attachments"."receipt_id" is not null and "inbound_attachments"."state" in ('draft', 'finalized'))
        or ("inbound_attachments"."receipt_id" is null and "inbound_attachments"."state" not in ('draft', 'finalized'))),
	CONSTRAINT "inbound_attachments_e_invoice_check" CHECK (("inbound_attachments"."e_invoice_syntax" is null and "inbound_attachments"."e_invoice_embedded" is null)
        or ("inbound_attachments"."e_invoice_syntax" is not null and "inbound_attachments"."e_invoice_embedded" is not null
            and "inbound_attachments"."e_invoice_syntax" in ('cii', 'ubl'))),
	CONSTRAINT "inbound_attachments_findings_check" CHECK (array_position("inbound_attachments"."findings", null) is null
        and "inbound_attachments"."findings" <@ array['sums_inconsistent', 'foreign_currency', 'credit_note', 'reverse_charge', 'unreadable']::text[])
);
--> statement-breakpoint
ALTER TABLE "inbound_attachments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "inbound_folder_cursors" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"mailbox_id" uuid NOT NULL,
	"folder" text NOT NULL,
	"server_key" text NOT NULL,
	"uid_validity" bigint NOT NULL,
	"last_uid" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbound_folder_cursors_uid_check" CHECK ("inbound_folder_cursors"."uid_validity" between 1 and 4294967295
        and "inbound_folder_cursors"."last_uid" between 0 and 4294967295),
	CONSTRAINT "inbound_folder_cursors_server_key_check" CHECK ("inbound_folder_cursors"."server_key" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "inbound_folder_cursors" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "inbound_mailboxes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"folders" text[] NOT NULL,
	"interval_minutes" integer DEFAULT 15 NOT NULL,
	"fetch_requested_at" timestamp with time zone,
	"last_fetch_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"last_failure_kind" text,
	"last_failure_detail" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbound_mailboxes_folders_check" CHECK (cardinality("inbound_mailboxes"."folders") between 1 and 5
        and array_position("inbound_mailboxes"."folders", null) is null
        and array_to_string("inbound_mailboxes"."folders", '/') !~ '[[:cntrl:]]'),
	CONSTRAINT "inbound_mailboxes_interval_check" CHECK ("inbound_mailboxes"."interval_minutes" in (5, 15, 30, 60, 240)),
	CONSTRAINT "inbound_mailboxes_failure_check" CHECK (("inbound_mailboxes"."last_failure_kind" is null and "inbound_mailboxes"."last_failure_detail" is null)
        or ("inbound_mailboxes"."last_failure_kind" is not null
            and "inbound_mailboxes"."last_failure_kind" in ('host_not_found', 'host_not_allowed', 'port_not_allowed', 'insecure_connection', 'timeout', 'connection_failed', 'tls_failed', 'auth_failed', 'recipient_rejected', 'message_rejected', 'folder_failed', 'secret_unreadable', 'attachment_changed', 'not_available', 'unknown')
            and ("inbound_mailboxes"."last_failure_detail" is null or char_length("inbound_mailboxes"."last_failure_detail") <= 300)))
);
--> statement-breakpoint
ALTER TABLE "inbound_mailboxes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "inbound_messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"mailbox_id" uuid NOT NULL,
	"folder" text NOT NULL,
	"uid_validity" bigint NOT NULL,
	"uid" bigint NOT NULL,
	"message_id_header" text,
	"from_address" text,
	"subject" text,
	"sent_at" timestamp with time zone,
	"received_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbound_messages_uid_check" CHECK ("inbound_messages"."uid_validity" between 1 and 4294967295
        and "inbound_messages"."uid" between 1 and 4294967295),
	CONSTRAINT "inbound_messages_text_check" CHECK ("inbound_messages"."folder" !~ '[[:cntrl:]]'
        and ("inbound_messages"."subject" is null
             or (char_length("inbound_messages"."subject") <= 200
                 and "inbound_messages"."subject" !~ '[[:cntrl:]]'))
        and ("inbound_messages"."from_address" is null
             or (char_length("inbound_messages"."from_address") <= 254
                 and "inbound_messages"."from_address" !~ '[[:cntrl:][:space:]]'))
        and ("inbound_messages"."message_id_header" is null
             or (char_length("inbound_messages"."message_id_header") between 1 and 300
                 and "inbound_messages"."message_id_header" !~ '[[:cntrl:][:space:]]')))
);
--> statement-breakpoint
ALTER TABLE "inbound_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "receipts" DROP CONSTRAINT "receipts_source_check";--> statement-breakpoint
ALTER TABLE "inbound_attachments" ADD CONSTRAINT "inbound_attachments_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_attachments" ADD CONSTRAINT "inbound_attachments_message_id_inbound_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."inbound_messages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_attachments" ADD CONSTRAINT "inbound_attachments_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_folder_cursors" ADD CONSTRAINT "inbound_folder_cursors_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_folder_cursors" ADD CONSTRAINT "inbound_folder_cursors_mailbox_id_inbound_mailboxes_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."inbound_mailboxes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_mailboxes" ADD CONSTRAINT "inbound_mailboxes_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_mailboxes" ADD CONSTRAINT "inbound_mailboxes_account_id_mail_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."mail_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_messages" ADD CONSTRAINT "inbound_messages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_messages" ADD CONSTRAINT "inbound_messages_mailbox_id_inbound_mailboxes_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."inbound_mailboxes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "inbound_attachments_position_unique" ON "inbound_attachments" USING btree ("workspace_id","message_id","position");--> statement-breakpoint
CREATE INDEX "inbound_attachments_workspace_state_idx" ON "inbound_attachments" USING btree ("workspace_id","state","created_at");--> statement-breakpoint
CREATE INDEX "inbound_attachments_workspace_receipt_idx" ON "inbound_attachments" USING btree ("workspace_id","receipt_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inbound_folder_cursors_folder_unique" ON "inbound_folder_cursors" USING btree ("workspace_id","mailbox_id","folder");--> statement-breakpoint
CREATE UNIQUE INDEX "inbound_mailboxes_account_unique" ON "inbound_mailboxes" USING btree ("workspace_id","account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inbound_messages_position_unique" ON "inbound_messages" USING btree ("workspace_id","mailbox_id","folder","uid_validity","uid");--> statement-breakpoint
CREATE UNIQUE INDEX "inbound_messages_message_id_unique" ON "inbound_messages" USING btree ("workspace_id","message_id_header") WHERE "inbound_messages"."message_id_header" is not null;--> statement-breakpoint
CREATE INDEX "inbound_messages_workspace_received_idx" ON "inbound_messages" USING btree ("workspace_id","received_at");--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_source_check" CHECK ("receipts"."source" in ('upload', 'manual', 'transaction', 'self_made', 'email', 'e_invoice'));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "inbound_attachments" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "inbound_folder_cursors" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "inbound_mailboxes" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "inbound_messages" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);