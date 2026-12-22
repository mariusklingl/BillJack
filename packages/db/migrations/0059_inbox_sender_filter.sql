ALTER TABLE "inbound_folder_cursors" DROP CONSTRAINT "inbound_folder_cursors_uid_check";--> statement-breakpoint
ALTER TABLE "inbound_messages" DROP CONSTRAINT "inbound_messages_text_check";--> statement-breakpoint
ALTER TABLE "ai_calls" ADD COLUMN "inbox_automatic" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "inbound_attachments" ADD COLUMN "ai_reading" text;--> statement-breakpoint
ALTER TABLE "inbound_attachments" ADD COLUMN "payee_iban" text;--> statement-breakpoint
ALTER TABLE "inbound_attachments" ADD COLUMN "bank_warning" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "inbound_attachments" ADD COLUMN "bank_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "inbound_attachments" ADD COLUMN "bank_confirmed_by" uuid;--> statement-breakpoint
ALTER TABLE "inbound_folder_cursors" ADD COLUMN "retry_from_uid" bigint;--> statement-breakpoint
ALTER TABLE "inbound_mailboxes" ADD COLUMN "sender_filter" text DEFAULT 'all' NOT NULL;--> statement-breakpoint
ALTER TABLE "inbound_mailboxes" ADD COLUMN "last_run_filtered" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "inbound_mailboxes" ADD COLUMN "last_run_deferred" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "inbound_messages" ADD COLUMN "disposition" text DEFAULT 'taken' NOT NULL;--> statement-breakpoint
ALTER TABLE "inbound_messages" ADD COLUMN "sender_domain" text;--> statement-breakpoint
ALTER TABLE "inbound_messages" ADD COLUMN "sender_known" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "inbound_messages" ADD COLUMN "sender_contact_id" uuid;--> statement-breakpoint
ALTER TABLE "inbound_attachments" ADD CONSTRAINT "inbound_attachments_bank_confirmed_by_users_id_fk" FOREIGN KEY ("bank_confirmed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_attachments" ADD CONSTRAINT "inbound_attachments_ai_reading_check" CHECK ("inbound_attachments"."ai_reading" is null or "inbound_attachments"."ai_reading" in ('queued', 'unknown_sender', 'share_used', 'limit_reached'));--> statement-breakpoint
ALTER TABLE "inbound_attachments" ADD CONSTRAINT "inbound_attachments_bank_check" CHECK (("inbound_attachments"."payee_iban" is null or "inbound_attachments"."payee_iban" ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$')
        and (not "inbound_attachments"."bank_warning" or "inbound_attachments"."payee_iban" is not null)
        and (("inbound_attachments"."bank_confirmed_at" is null and "inbound_attachments"."bank_confirmed_by" is null)
             or ("inbound_attachments"."bank_confirmed_at" is not null and "inbound_attachments"."bank_warning")));--> statement-breakpoint
ALTER TABLE "inbound_folder_cursors" ADD CONSTRAINT "inbound_folder_cursors_uid_check" CHECK ("inbound_folder_cursors"."uid_validity" between 1 and 4294967295
        and "inbound_folder_cursors"."last_uid" between 0 and 4294967295
        and ("inbound_folder_cursors"."retry_from_uid" is null
             or "inbound_folder_cursors"."retry_from_uid" between 1 and 4294967295));--> statement-breakpoint
ALTER TABLE "inbound_mailboxes" ADD CONSTRAINT "inbound_mailboxes_sender_filter_check" CHECK ("inbound_mailboxes"."sender_filter" in ('all', 'known_contacts'));--> statement-breakpoint
ALTER TABLE "inbound_mailboxes" ADD CONSTRAINT "inbound_mailboxes_last_run_check" CHECK ("inbound_mailboxes"."last_run_filtered" >= 0 and "inbound_mailboxes"."last_run_deferred" >= 0);--> statement-breakpoint
ALTER TABLE "inbound_messages" ADD CONSTRAINT "inbound_messages_disposition_check" CHECK ("inbound_messages"."disposition" = 'taken'
        or ("inbound_messages"."disposition" = 'filtered' and "inbound_messages"."from_address" is null and not "inbound_messages"."sender_known"
            and "inbound_messages"."sender_contact_id" is null
            and ("inbound_messages"."subject" is null
                 or char_length("inbound_messages"."subject") <= 60)));--> statement-breakpoint
ALTER TABLE "inbound_messages" ADD CONSTRAINT "inbound_messages_sender_check" CHECK ("inbound_messages"."sender_contact_id" is null or "inbound_messages"."sender_known");--> statement-breakpoint
ALTER TABLE "inbound_messages" ADD CONSTRAINT "inbound_messages_text_check" CHECK ("inbound_messages"."folder" !~ '[[:cntrl:]]'
        and ("inbound_messages"."subject" is null
             or (char_length("inbound_messages"."subject") <= 200
                 and "inbound_messages"."subject" !~ '[[:cntrl:]]'))
        and ("inbound_messages"."from_address" is null
             or (char_length("inbound_messages"."from_address") <= 254
                 and "inbound_messages"."from_address" !~ '[[:cntrl:][:space:]]'))
        and ("inbound_messages"."message_id_header" is null
             or (char_length("inbound_messages"."message_id_header") between 1 and 300
                 and "inbound_messages"."message_id_header" !~ '[[:cntrl:][:space:]]'))
        and ("inbound_messages"."sender_domain" is null
             or (char_length("inbound_messages"."sender_domain") between 1 and 253
                 and "inbound_messages"."sender_domain" !~ '[[:cntrl:][:space:]@]')));