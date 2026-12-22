-- Guards of the e-invoices (work package 7.4, INV-20, R-GOBD-01).
-- The XML of a finalized invoice is written once, stored as a file with its hash and never
-- calculated again: no update, no delete. The invoice is a finalized invoice (not a correction)
-- and, like the file, belongs to the same workspace.
-- SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards).

CREATE FUNCTION billjack_invoice_e_invoices_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  invoice record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'invoice_e_invoices: an e-invoice cannot be deleted' USING ERRCODE = 'BJ001';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'invoice_e_invoices: an e-invoice is immutable' USING ERRCODE = 'BJ001';
  END IF;

  SELECT workspace_id, kind, finalized_at INTO invoice FROM invoices WHERE id = NEW.invoice_id;
  IF NOT FOUND OR invoice.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
    RAISE EXCEPTION 'invoice_e_invoices: the invoice does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  IF invoice.kind <> 'invoice' OR invoice.finalized_at IS NULL THEN
    RAISE EXCEPTION 'invoice_e_invoices: only a finalized invoice gets an e-invoice'
      USING ERRCODE = 'BJ001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM files WHERE id = NEW.file_id AND workspace_id = NEW.workspace_id) THEN
    RAISE EXCEPTION 'invoice_e_invoices: the file does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER invoice_e_invoices_guard BEFORE INSERT OR UPDATE OR DELETE ON "invoice_e_invoices"
  FOR EACH ROW EXECUTE FUNCTION billjack_invoice_e_invoices_guard();
--> statement-breakpoint
CREATE TRIGGER invoice_e_invoices_no_truncate BEFORE TRUNCATE ON "invoice_e_invoices"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
