-- Guards of the reports module (R-EUR-07, R-GOBD-01, plan/03-datenmodell.md §7).
-- A snapshot is the frozen EÜR of a closed year: it is only written for a year that is locked
-- (`period_locks` of the allocation module, in the same transaction), its PDF belongs to the
-- same workspace, and it can never be changed or deleted.
-- SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards).

CREATE FUNCTION billjack_euer_snapshots_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  pdf record;
BEGIN
  -- The lookups run with the caller's rights, so a row of another workspace is not found.
  IF NOT EXISTS (SELECT 1 FROM period_locks
                  WHERE workspace_id = NEW.workspace_id AND tax_year = NEW.tax_year) THEN
    RAISE EXCEPTION 'euer_snapshots: only a locked year has a snapshot (R-EUR-07)'
      USING ERRCODE = 'BJ001';
  END IF;
  SELECT workspace_id, mime INTO pdf FROM files WHERE id = NEW.pdf_file_id;
  IF NOT FOUND OR pdf.workspace_id IS DISTINCT FROM NEW.workspace_id
     OR pdf.mime IS DISTINCT FROM 'application/pdf' THEN
    RAISE EXCEPTION 'euer_snapshots: the PDF does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER euer_snapshots_guard BEFORE INSERT ON "euer_snapshots"
  FOR EACH ROW EXECUTE FUNCTION billjack_euer_snapshots_guard();
--> statement-breakpoint
CREATE TRIGGER euer_snapshots_immutable BEFORE UPDATE OR DELETE ON "euer_snapshots"
  FOR EACH ROW EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER euer_snapshots_no_truncate BEFORE TRUNCATE ON "euer_snapshots"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
REVOKE UPDATE, DELETE ON "euer_snapshots" FROM billjack_app;
