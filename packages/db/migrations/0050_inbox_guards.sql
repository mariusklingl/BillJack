-- Guards of the inbox (work package 7.3, MAIL-08, RCP-15).
-- A mail read from the mailbox is a record of what arrived: it never changes and is never
-- deleted. Of an attachment only the state moves on – pending → draft/failed/discarded,
-- failed → pending/draft/discarded, draft → finalized/discarded, skipped → discarded – and the
-- e-invoice result is written once, when the draft is made. File and mail belong to the same
-- workspace. SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards).

CREATE FUNCTION billjack_inbound_messages_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mailbox record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'inbound_messages: a received mail cannot be deleted' USING ERRCODE = 'BJ001';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'inbound_messages: a received mail is immutable' USING ERRCODE = 'BJ001';
  END IF;
  SELECT workspace_id INTO mailbox FROM inbound_mailboxes WHERE id = NEW.mailbox_id;
  IF NOT FOUND OR mailbox.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
    RAISE EXCEPTION 'inbound_messages: the mailbox does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER inbound_messages_guard BEFORE INSERT OR UPDATE OR DELETE ON "inbound_messages"
  FOR EACH ROW EXECUTE FUNCTION billjack_inbound_messages_guard();
--> statement-breakpoint
CREATE TRIGGER inbound_messages_no_truncate BEFORE TRUNCATE ON "inbound_messages"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE FUNCTION billjack_inbound_attachments_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY['state', 'receipt_id', 'e_invoice_syntax', 'e_invoice_embedded',
                                   'findings', 'updated_at'];
  owner record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'inbound_attachments: an attachment cannot be deleted' USING ERRCODE = 'BJ001';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable) THEN
      RAISE EXCEPTION 'inbound_attachments: only the state of an attachment changes'
        USING ERRCODE = 'BJ001';
    END IF;
    IF NEW.state IS DISTINCT FROM OLD.state AND NOT (
         (OLD.state = 'pending' AND NEW.state IN ('draft', 'failed', 'discarded'))
      OR (OLD.state = 'failed' AND NEW.state IN ('pending', 'draft', 'discarded'))
      OR (OLD.state = 'draft' AND NEW.state IN ('finalized', 'discarded'))
      OR (OLD.state = 'skipped' AND NEW.state = 'discarded')
    ) THEN
      RAISE EXCEPTION 'inbound_attachments: % cannot become %', OLD.state, NEW.state
        USING ERRCODE = 'BJ001';
    END IF;
    -- The receipt is set when the draft is made and kept until it is finalized or discarded.
    IF OLD.receipt_id IS NOT NULL AND NEW.receipt_id IS NOT NULL
       AND NEW.receipt_id IS DISTINCT FROM OLD.receipt_id THEN
      RAISE EXCEPTION 'inbound_attachments: the receipt cannot be exchanged' USING ERRCODE = 'BJ001';
    END IF;
    -- What reading the e-invoice found is written once, when leaving pending/failed.
    IF OLD.state NOT IN ('pending', 'failed')
       AND (NEW.e_invoice_syntax IS DISTINCT FROM OLD.e_invoice_syntax
            OR NEW.e_invoice_embedded IS DISTINCT FROM OLD.e_invoice_embedded
            OR NEW.findings IS DISTINCT FROM OLD.findings) THEN
      RAISE EXCEPTION 'inbound_attachments: the e-invoice result is written once'
        USING ERRCODE = 'BJ001';
    END IF;
    RETURN NEW;
  END IF;

  -- INSERT: a new attachment waits for its draft or was skipped.
  IF NEW.state NOT IN ('pending', 'skipped') OR NEW.receipt_id IS NOT NULL THEN
    RAISE EXCEPTION 'inbound_attachments: a new attachment is pending or skipped'
      USING ERRCODE = 'BJ001';
  END IF;
  SELECT workspace_id INTO owner FROM inbound_messages WHERE id = NEW.message_id;
  IF NOT FOUND OR owner.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
    RAISE EXCEPTION 'inbound_attachments: the mail does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  IF NEW.file_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM files WHERE id = NEW.file_id AND workspace_id = NEW.workspace_id) THEN
    RAISE EXCEPTION 'inbound_attachments: the file does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER inbound_attachments_guard BEFORE INSERT OR UPDATE OR DELETE ON "inbound_attachments"
  FOR EACH ROW EXECUTE FUNCTION billjack_inbound_attachments_guard();
--> statement-breakpoint
CREATE TRIGGER inbound_attachments_no_truncate BEFORE TRUNCATE ON "inbound_attachments"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
-- The mailbox reads the IMAP access of a mail account of its own workspace, and a folder cursor
-- belongs to a mailbox of its own workspace.
CREATE FUNCTION billjack_inbound_mailboxes_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM mail_accounts WHERE id = NEW.account_id AND workspace_id = NEW.workspace_id) THEN
    RAISE EXCEPTION 'inbound_mailboxes: the mail account does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER inbound_mailboxes_guard BEFORE INSERT OR UPDATE ON "inbound_mailboxes"
  FOR EACH ROW EXECUTE FUNCTION billjack_inbound_mailboxes_guard();
--> statement-breakpoint
CREATE FUNCTION billjack_inbound_folder_cursors_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM inbound_mailboxes WHERE id = NEW.mailbox_id AND workspace_id = NEW.workspace_id) THEN
    RAISE EXCEPTION 'inbound_folder_cursors: the mailbox does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER inbound_folder_cursors_guard BEFORE INSERT OR UPDATE ON "inbound_folder_cursors"
  FOR EACH ROW EXECUTE FUNCTION billjack_inbound_folder_cursors_guard();
