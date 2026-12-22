-- Guards of the delivery module (work package 3.2, R-GOBD-01, R-GOBD-04, plan/03-datenmodell.md §2).
-- A message is a business letter: what was sent (sender, recipients, subject, text, attachment,
-- Message-ID) never changes; while it is queued only its delivery state moves on; once it is
-- `sent` or `failed` nothing changes; no message is ever deleted.
-- SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards).

CREATE FUNCTION billjack_mail_messages_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  delivery constant text[] := ARRAY['status', 'attempts', 'next_attempt_at', 'last_failure_kind',
                                    'last_failure_detail', 'sent_at', 'failed_at', 'archive_state',
                                    'retain_until', 'updated_at'];
  other record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'mail_messages: a message is kept, never deleted (R-GOBD-04)'
      USING ERRCODE = 'BJ001';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status <> 'queued' THEN
      RAISE EXCEPTION 'mail_messages: a sent or failed message cannot change (R-GOBD-01)'
        USING ERRCODE = 'BJ001';
    END IF;
    IF (to_jsonb(NEW) - delivery) IS DISTINCT FROM (to_jsonb(OLD) - delivery) THEN
      RAISE EXCEPTION 'mail_messages: what is sent cannot change (R-GOBD-01)'
        USING ERRCODE = 'BJ001';
    END IF;
    IF NEW.attempts < OLD.attempts THEN
      RAISE EXCEPTION 'mail_messages: attempts only count up' USING ERRCODE = 'BJ001';
    END IF;
    RETURN NEW;
  END IF;

  -- INSERT: a new message starts in the queue, untried. The lookups run with the caller's
  -- rights, so a row of another workspace is not found.
  IF NEW.status <> 'queued' OR NEW.attempts <> 0 OR NEW.last_failure_kind IS NOT NULL THEN
    RAISE EXCEPTION 'mail_messages: a message starts queued and untried' USING ERRCODE = 'BJ001';
  END IF;
  SELECT workspace_id INTO other FROM mail_accounts WHERE id = NEW.account_id;
  IF NOT FOUND OR other.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
    RAISE EXCEPTION 'mail_messages: the mailbox does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  SELECT workspace_id, sha256 INTO other FROM files WHERE id = NEW.attachment_file_id;
  IF NOT FOUND OR other.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
    RAISE EXCEPTION 'mail_messages: the attachment does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  IF other.sha256 IS DISTINCT FROM NEW.attachment_sha256 THEN
    RAISE EXCEPTION 'mail_messages: the attachment hash does not match the stored file'
      USING ERRCODE = 'BJ001';
  END IF;
  IF NEW.resend_of_id IS NOT NULL THEN
    SELECT workspace_id, status INTO other FROM mail_messages WHERE id = NEW.resend_of_id;
    IF NOT FOUND OR other.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
      RAISE EXCEPTION 'mail_messages: the repeated message does not belong to this workspace'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER mail_messages_guard BEFORE INSERT OR UPDATE OR DELETE ON "mail_messages"
  FOR EACH ROW EXECUTE FUNCTION billjack_mail_messages_guard();
--> statement-breakpoint
CREATE TRIGGER mail_messages_no_truncate BEFORE TRUNCATE ON "mail_messages"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint

-- The mailbox can change, but never move to another workspace; a mailbox with messages stays
-- (the foreign key of mail_messages refuses its deletion).
CREATE FUNCTION billjack_mail_accounts_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN
    RAISE EXCEPTION 'mail_accounts: id and workspace cannot change' USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER mail_accounts_guard BEFORE UPDATE ON "mail_accounts"
  FOR EACH ROW EXECUTE FUNCTION billjack_mail_accounts_guard();
