-- Guards of the invoices module (R-RE-04, R-GOBD-01, plan/03-datenmodell.md §4).
-- A draft is free; a finalized invoice is a document: only its payment state and the mark of
-- the first sending may change, its items not at all, and it can never be deleted.
-- SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards).

CREATE FUNCTION billjack_invoices_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  origin record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.finalized_at IS NOT NULL THEN
      RAISE EXCEPTION 'invoices: a finalized invoice cannot be deleted (R-RE-04)'
        USING ERRCODE = 'BJ001';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
       OR NEW.kind IS DISTINCT FROM OLD.kind THEN
      RAISE EXCEPTION 'invoices: id, workspace and kind cannot change' USING ERRCODE = 'BJ001';
    END IF;
    IF OLD.finalized_at IS NOT NULL THEN
      IF (to_jsonb(NEW) - ARRAY['status', 'open_cents', 'first_sent_at', 'updated_at'])
         IS DISTINCT FROM
         (to_jsonb(OLD) - ARRAY['status', 'open_cents', 'first_sent_at', 'updated_at']) THEN
        RAISE EXCEPTION 'invoices: a finalized invoice is immutable (R-RE-04)'
          USING ERRCODE = 'BJ001';
      END IF;
      IF OLD.first_sent_at IS NOT NULL AND NEW.first_sent_at IS DISTINCT FROM OLD.first_sent_at THEN
        RAISE EXCEPTION 'invoices: first_sent_at is set once (R-RE-09)' USING ERRCODE = 'BJ001';
      END IF;
      RETURN NEW;
    END IF;
  END IF;

  -- INSERT, or UPDATE of a draft: a correction names a finalized invoice of the same workspace
  -- (R-KOR-01). The lookup runs with the caller's rights, so another workspace's row is not found.
  IF NEW.corrects_invoice_id IS NOT NULL THEN
    SELECT kind, workspace_id, finalized_at INTO origin
      FROM invoices WHERE id = NEW.corrects_invoice_id;
    IF NOT FOUND OR origin.workspace_id IS DISTINCT FROM NEW.workspace_id
       OR origin.kind <> 'invoice' OR origin.finalized_at IS NULL THEN
      RAISE EXCEPTION 'invoices: a correction must name a finalized invoice of its workspace (R-KOR-01)'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER invoices_guard BEFORE INSERT OR UPDATE OR DELETE ON "invoices"
  FOR EACH ROW EXECUTE FUNCTION billjack_invoices_guard();
--> statement-breakpoint
CREATE TRIGGER invoices_no_truncate BEFORE TRUNCATE ON "invoices"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint

-- Items follow their invoice. The parent row is read FOR SHARE: a transaction that finalizes
-- the invoice holds it locked, so an item cannot slip in between "PDF rendered" and "finalized"
-- – the writer waits, then sees the finalized invoice and is refused.
CREATE FUNCTION billjack_invoice_items_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent record;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    SELECT workspace_id, finalized_at INTO parent
      FROM invoices WHERE id = OLD.invoice_id FOR SHARE;
    IF FOUND AND parent.finalized_at IS NOT NULL THEN
      RAISE EXCEPTION 'invoice_items: the invoice is finalized (R-RE-04)' USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    SELECT workspace_id, finalized_at INTO parent
      FROM invoices WHERE id = NEW.invoice_id FOR SHARE;
    IF NOT FOUND OR parent.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
      RAISE EXCEPTION 'invoice_items: the invoice does not belong to this workspace'
        USING ERRCODE = 'BJ001';
    END IF;
    IF parent.finalized_at IS NOT NULL THEN
      RAISE EXCEPTION 'invoice_items: the invoice is finalized (R-RE-04)' USING ERRCODE = 'BJ001';
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER invoice_items_guard BEFORE INSERT OR UPDATE OR DELETE ON "invoice_items"
  FOR EACH ROW EXECUTE FUNCTION billjack_invoice_items_guard();
--> statement-breakpoint
CREATE TRIGGER invoice_items_no_truncate BEFORE TRUNCATE ON "invoice_items"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
