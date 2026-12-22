-- R-KOR-01, R-KOR-03 (review 6.2, B4): a taken-over invoice (`legacy`) has no items, only its
-- gross amount. Its cancellation reverses that amount as one collective item at position 1
-- ("Storno Rechnung <Nr.> vom <Datum>"). The guard of 0017 asked every item of a correction to
-- name an item of the invoice; for a legacy invoice without items position 1 stands for the whole.
-- Everything else of the guard stays as it was.
CREATE OR REPLACE FUNCTION billjack_correction_items_guard() RETURNS trigger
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
                    WHERE invoice_id = parent.corrects_invoice_id AND position = NEW.position)
       AND NOT (
         NEW.position = 1
         AND EXISTS (SELECT 1 FROM invoices
                      WHERE id = parent.corrects_invoice_id AND legacy)
         AND NOT EXISTS (SELECT 1 FROM invoice_items
                          WHERE invoice_id = parent.corrects_invoice_id)
       ) THEN
      RAISE EXCEPTION 'corrections: an item names an item of the invoice by position (R-KOR-01)'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
