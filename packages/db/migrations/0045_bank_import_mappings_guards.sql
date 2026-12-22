-- Guards of the column mappings (work package 9.2b, R-BANK-01, R-GOBD-01).
-- A mapping says how the files of an account were read: it is written once and never changed or
-- deleted – a changed mapping is a new row. It belongs to a bank account of its own workspace, and
-- an import that names a mapping names one of its own account.
-- SQLSTATE BJ001 = "this data cannot be changed" (see kernel_guards).

CREATE TRIGGER bank_import_mappings_immutable BEFORE UPDATE OR DELETE ON "bank_import_mappings"
  FOR EACH ROW EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER bank_import_mappings_no_truncate BEFORE TRUNCATE ON "bank_import_mappings"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON "bank_import_mappings" FROM billjack_app;
--> statement-breakpoint

-- The lookup runs with the caller's rights, so an account of another workspace is not found.
CREATE FUNCTION billjack_bank_import_mappings_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  account record;
BEGIN
  SELECT workspace_id, kind INTO account FROM payment_accounts WHERE id = NEW.account_id;
  IF NOT FOUND OR account.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
    RAISE EXCEPTION 'bank_import_mappings: the account does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  IF account.kind <> 'bank' THEN
    RAISE EXCEPTION 'bank_import_mappings: only bank accounts take a mapping'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER bank_import_mappings_guard BEFORE INSERT ON "bank_import_mappings"
  FOR EACH ROW EXECUTE FUNCTION billjack_bank_import_mappings_guard();
--> statement-breakpoint

-- An import names a mapping of its own account (and so of its own workspace).
CREATE FUNCTION billjack_bank_imports_mapping_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mapping record;
BEGIN
  IF NEW.mapping_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT workspace_id, account_id INTO mapping FROM bank_import_mappings WHERE id = NEW.mapping_id;
  IF NOT FOUND OR mapping.workspace_id IS DISTINCT FROM NEW.workspace_id
     OR mapping.account_id IS DISTINCT FROM NEW.account_id THEN
    RAISE EXCEPTION 'bank_imports: the mapping does not belong to this account'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER bank_imports_mapping_guard BEFORE INSERT ON "bank_imports"
  FOR EACH ROW EXECUTE FUNCTION billjack_bank_imports_mapping_guard();
