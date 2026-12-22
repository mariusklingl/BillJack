-- Guards of corrections (work package 3.3; R-KOR-01 … R-KOR-05, plan/05-fachregeln.md §5).
-- Corrections are rows of `invoices` with `kind = 'correction'`; 0009_invoices_guards already
-- makes them name a finalized invoice and locks them once finalized. These guards add what the
-- service checks under the lock of the invoice, as the net below it:
--   • a finalized correction credits: its total is negative, its open amount (what is owed back)
--     lies between that total and 0;
--   • all finalized corrections of an invoice together credit at most its total (R-KOR-04), and a
--     cancellation reverses exactly the whole invoice, as its only correction (R-KOR-03);
--   • a finalized invoice's open amount never exceeds what corrections left of it (R-KOR-05), and
--     it is `cancelled` exactly when corrections credit all of it (R-KOR-03, R-KOR-07);
--   • an item of a correction credits (amount ≤ 0) and names an item of the invoice by position.
-- SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards). The lookups run with
-- the caller's rights, so rows of another workspace are never seen.

CREATE FUNCTION billjack_corrections_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  origin record;
  credited bigint;
BEGIN
  IF NEW.kind = 'correction' THEN
    IF NEW.finalized_at IS NOT NULL THEN
      IF NEW.gross_cents >= 0 OR NEW.open_cents < NEW.gross_cents OR NEW.open_cents > 0 THEN
        RAISE EXCEPTION 'corrections: a finalized correction credits, and owes back at most that (R-KOR-05)'
          USING ERRCODE = 'BJ001';
      END IF;
      IF TG_OP = 'INSERT' OR OLD.finalized_at IS NULL THEN
        SELECT gross_cents INTO origin FROM invoices WHERE id = NEW.corrects_invoice_id FOR UPDATE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'corrections: the invoice is not in this workspace (R-KOR-01)'
            USING ERRCODE = 'BJ001';
        END IF;
        SELECT coalesce(sum(-gross_cents), 0) INTO credited FROM invoices
          WHERE corrects_invoice_id = NEW.corrects_invoice_id AND kind = 'correction'
            AND finalized_at IS NOT NULL AND id <> NEW.id;
        IF credited - NEW.gross_cents > origin.gross_cents THEN
          RAISE EXCEPTION 'corrections: more than the invoice total would be credited (R-KOR-04)'
            USING ERRCODE = 'BJ001';
        END IF;
        IF NEW.correction_kind = 'cancellation'
           AND (credited <> 0 OR -NEW.gross_cents <> origin.gross_cents) THEN
          RAISE EXCEPTION 'corrections: a cancellation reverses the whole invoice, once (R-KOR-03)'
            USING ERRCODE = 'BJ001';
        END IF;
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.finalized_at IS NOT NULL
     AND (NEW.open_cents IS DISTINCT FROM OLD.open_cents
          OR NEW.status IS DISTINCT FROM OLD.status) THEN
    SELECT coalesce(sum(-gross_cents), 0) INTO credited FROM invoices
      WHERE corrects_invoice_id = NEW.id AND kind = 'correction' AND finalized_at IS NOT NULL;
    -- Without corrections the CHECK invoices_open_range_check already speaks (0 … total).
    IF credited > 0 AND NEW.open_cents > NEW.gross_cents - credited THEN
      RAISE EXCEPTION 'corrections: the open amount exceeds what corrections left (R-KOR-05)'
        USING ERRCODE = 'BJ001';
    END IF;
    IF (NEW.status = 'cancelled') IS DISTINCT FROM (credited > 0 AND credited = NEW.gross_cents) THEN
      RAISE EXCEPTION 'corrections: an invoice is cancelled exactly when all of it is corrected (R-KOR-03)'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER invoices_corrections_guard BEFORE INSERT OR UPDATE ON "invoices"
  FOR EACH ROW EXECUTE FUNCTION billjack_corrections_guard();
--> statement-breakpoint

CREATE FUNCTION billjack_correction_items_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent record;
BEGIN
  SELECT kind, corrects_invoice_id INTO parent FROM invoices WHERE id = NEW.invoice_id;
  IF FOUND AND parent.kind = 'correction' THEN
    IF NEW.net_cents > 0 OR NEW.gross_cents > 0 THEN
      RAISE EXCEPTION 'corrections: an item of a correction credits (R-KOR-04)'
        USING ERRCODE = 'BJ001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM invoice_items
                    WHERE invoice_id = parent.corrects_invoice_id AND position = NEW.position) THEN
      RAISE EXCEPTION 'corrections: an item names an item of the invoice by position (R-KOR-01)'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER invoice_items_corrections_guard BEFORE INSERT OR UPDATE ON "invoice_items"
  FOR EACH ROW EXECUTE FUNCTION billjack_correction_items_guard();
