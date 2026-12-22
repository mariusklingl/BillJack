-- Guards of the receipts module (R-BEL-01, R-BEL-03, R-GOBD-01, plan/03-datenmodell.md §5).
-- A draft is free; a finalized receipt is a record: only its payment state, the rate of its
-- payment and its cancellation may change, its items not at all, and it can never be deleted.
-- SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards).

CREATE FUNCTION billjack_receipts_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY['status', 'open_cents', 'exchange_rate', 'exchange_rate_source',
                                   'cancelled_at', 'cancel_reason', 'updated_at'];
  origin record;
  line record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.finalized_at IS NOT NULL THEN
      RAISE EXCEPTION 'receipts: a finalized receipt cannot be deleted (R-BEL-03)'
        USING ERRCODE = 'BJ001';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN
      RAISE EXCEPTION 'receipts: id and workspace cannot change' USING ERRCODE = 'BJ001';
    END IF;
    IF OLD.finalized_at IS NOT NULL THEN
      IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable) THEN
        RAISE EXCEPTION 'receipts: a finalized receipt is immutable (R-BEL-03)'
          USING ERRCODE = 'BJ001';
      END IF;
      -- Cancelled is final: nothing but the timestamp of the row changes any more.
      IF OLD.cancelled_at IS NOT NULL
         AND (to_jsonb(NEW) - ARRAY['updated_at']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['updated_at']) THEN
        RAISE EXCEPTION 'receipts: a cancelled receipt cannot change (R-BEL-03)'
          USING ERRCODE = 'BJ001';
      END IF;
      -- Only a receipt nothing is paid on can be cancelled.
      IF OLD.cancelled_at IS NULL AND NEW.cancelled_at IS NOT NULL
         AND (OLD.open_cents <> OLD.gross_cents OR NEW.open_cents <> NEW.gross_cents) THEN
        RAISE EXCEPTION 'receipts: a receipt with payments cannot be cancelled (R-BEL-03)'
          USING ERRCODE = 'BJ001';
      END IF;
      RETURN NEW;
    END IF;
  END IF;

  -- INSERT, or UPDATE of a draft. The lookups run with the caller's rights, so a row of another
  -- workspace is not found.
  IF NEW.source_transaction_id IS NOT NULL THEN
    SELECT workspace_id INTO origin FROM transactions WHERE id = NEW.source_transaction_id;
    IF NOT FOUND OR origin.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
      RAISE EXCEPTION 'receipts: the bank line does not belong to this workspace'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  IF NEW.replaces_receipt_id IS NOT NULL THEN
    SELECT workspace_id, cancelled_at INTO origin FROM receipts WHERE id = NEW.replaces_receipt_id;
    IF NOT FOUND OR origin.workspace_id IS DISTINCT FROM NEW.workspace_id
       OR origin.cancelled_at IS NULL THEN
      RAISE EXCEPTION 'receipts: only a cancelled receipt of this workspace can be replaced (R-BEL-03)'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;

  -- Finalizing (R-BEL-01): at least one item, every item with category and amount, and the
  -- total is the sum of the items.
  IF NEW.finalized_at IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'receipts: a receipt is created as a draft and finalized afterwards'
        USING ERRCODE = 'BJ001';
    END IF;
    SELECT count(*) AS lines,
           count(*) FILTER (WHERE category_id IS NULL OR amount_cents IS NULL) AS incomplete,
           coalesce(sum(amount_cents), 0) AS total
      INTO line FROM receipt_items WHERE receipt_id = NEW.id;
    IF line.lines = 0 OR line.incomplete > 0 OR line.total <> NEW.gross_cents THEN
      RAISE EXCEPTION 'receipts: the items do not add up to the receipt (R-BEL-01)'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER receipts_guard BEFORE INSERT OR UPDATE OR DELETE ON "receipts"
  FOR EACH ROW EXECUTE FUNCTION billjack_receipts_guard();
--> statement-breakpoint
CREATE TRIGGER receipts_no_truncate BEFORE TRUNCATE ON "receipts"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint

-- Items follow their receipt. The parent row is read FOR SHARE: a transaction that finalizes
-- the receipt holds it locked, so an item cannot slip in between "sum checked" and "finalized"
-- – the writer waits, then sees the finalized receipt and is refused.
CREATE FUNCTION billjack_receipt_items_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent record;
  category record;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    SELECT workspace_id, finalized_at INTO parent
      FROM receipts WHERE id = OLD.receipt_id FOR SHARE;
    IF FOUND AND parent.finalized_at IS NOT NULL THEN
      RAISE EXCEPTION 'receipt_items: the receipt is finalized (R-BEL-03)' USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    SELECT workspace_id, finalized_at INTO parent
      FROM receipts WHERE id = NEW.receipt_id FOR SHARE;
    IF NOT FOUND OR parent.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
      RAISE EXCEPTION 'receipt_items: the receipt does not belong to this workspace'
        USING ERRCODE = 'BJ001';
    END IF;
    IF parent.finalized_at IS NOT NULL THEN
      RAISE EXCEPTION 'receipt_items: the receipt is finalized (R-BEL-03)' USING ERRCODE = 'BJ001';
    END IF;
    IF NEW.category_id IS NOT NULL THEN
      SELECT workspace_id INTO category FROM categories WHERE id = NEW.category_id;
      IF NOT FOUND OR category.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
        RAISE EXCEPTION 'receipt_items: the category does not belong to this workspace'
          USING ERRCODE = 'BJ001';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER receipt_items_guard BEFORE INSERT OR UPDATE OR DELETE ON "receipt_items"
  FOR EACH ROW EXECUTE FUNCTION billjack_receipt_items_guard();
--> statement-breakpoint
CREATE TRIGGER receipt_items_no_truncate BEFORE TRUNCATE ON "receipt_items"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
