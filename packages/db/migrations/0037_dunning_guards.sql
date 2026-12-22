-- Guards of dunning (work package 7.4, R-GOBD-01).
-- A reminder or dunning letter is a sent business letter: written once with its amounts, texts
-- and stored PDF, never changed and never deleted. Only the first sending is marked (`sent_at`
-- once). The invoice and the contact belong to the same workspace, the invoice is a finalized
-- invoice (not a correction). The levels are settings and may change freely.
-- SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards).

CREATE FUNCTION billjack_dunning_notices_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  invoice record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'dunning_notices: a letter cannot be deleted' USING ERRCODE = 'BJ001';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'sent_at') IS DISTINCT FROM (to_jsonb(OLD) - 'sent_at') THEN
      RAISE EXCEPTION 'dunning_notices: a letter is immutable' USING ERRCODE = 'BJ001';
    END IF;
    IF OLD.sent_at IS NOT NULL AND NEW.sent_at IS DISTINCT FROM OLD.sent_at THEN
      RAISE EXCEPTION 'dunning_notices: the sending is marked once' USING ERRCODE = 'BJ001';
    END IF;
    RETURN NEW;
  END IF;

  SELECT workspace_id, kind, finalized_at INTO invoice FROM invoices WHERE id = NEW.invoice_id;
  IF NOT FOUND OR invoice.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
    RAISE EXCEPTION 'dunning_notices: the invoice does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  IF invoice.kind <> 'invoice' OR invoice.finalized_at IS NULL THEN
    RAISE EXCEPTION 'dunning_notices: only a finalized invoice is dunned' USING ERRCODE = 'BJ001';
  END IF;
  IF NEW.contact_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM contacts WHERE id = NEW.contact_id AND workspace_id = NEW.workspace_id
  ) THEN
    RAISE EXCEPTION 'dunning_notices: the contact does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER dunning_notices_guard BEFORE INSERT OR UPDATE OR DELETE ON "dunning_notices"
  FOR EACH ROW EXECUTE FUNCTION billjack_dunning_notices_guard();
--> statement-breakpoint
CREATE TRIGGER dunning_notices_no_truncate BEFORE TRUNCATE ON "dunning_notices"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
