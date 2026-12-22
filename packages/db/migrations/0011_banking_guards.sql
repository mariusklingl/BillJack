-- Guards of the banking module (R-BANK-05, R-GOBD-01, plan/03-datenmodell.md §6).
-- A transaction is a fact from outside: after it is stored, only its allocation state, its open
-- amount and its note change. An import is a record of what was taken over: it never changes.
-- Accounts are archived, never deleted. SQLSTATE BJ001 = "this data cannot be changed".

CREATE TRIGGER bank_imports_immutable BEFORE UPDATE OR DELETE ON "bank_imports"
  FOR EACH ROW EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER bank_imports_no_truncate BEFORE TRUNCATE ON "bank_imports"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
REVOKE UPDATE, DELETE ON "bank_imports" FROM billjack_app;
--> statement-breakpoint

-- An import belongs to an account of its own workspace. The lookup runs with the caller's
-- rights, so a row of another workspace is simply not found.
CREATE FUNCTION billjack_bank_imports_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  account record;
BEGIN
  SELECT workspace_id, kind, archived_at INTO account
    FROM payment_accounts WHERE id = NEW.account_id;
  IF NOT FOUND OR account.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
    RAISE EXCEPTION 'bank_imports: the account does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  IF account.kind <> 'bank' THEN
    RAISE EXCEPTION 'bank_imports: only bank accounts take an import' USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER bank_imports_guard BEFORE INSERT ON "bank_imports"
  FOR EACH ROW EXECUTE FUNCTION billjack_bank_imports_guard();
--> statement-breakpoint

CREATE FUNCTION billjack_transactions_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  account record;
  import record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'transactions: a transaction cannot be deleted (R-BANK-05)'
      USING ERRCODE = 'BJ001';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - ARRAY['open_cents', 'state', 'note', 'updated_at'])
       IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['open_cents', 'state', 'note', 'updated_at']) THEN
      RAISE EXCEPTION 'transactions: only open amount, state and note can change (R-BANK-05)'
        USING ERRCODE = 'BJ001';
    END IF;
    RETURN NEW;
  END IF;

  -- INSERT: account and import belong to the same workspace, the import to the same account.
  SELECT workspace_id INTO account FROM payment_accounts WHERE id = NEW.account_id;
  IF NOT FOUND OR account.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
    RAISE EXCEPTION 'transactions: the account does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  IF NEW.import_id IS NOT NULL THEN
    SELECT workspace_id, account_id INTO import FROM bank_imports WHERE id = NEW.import_id;
    IF NOT FOUND OR import.workspace_id IS DISTINCT FROM NEW.workspace_id
       OR import.account_id IS DISTINCT FROM NEW.account_id THEN
      RAISE EXCEPTION 'transactions: the import does not belong to this account'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER transactions_guard BEFORE INSERT OR UPDATE OR DELETE ON "transactions"
  FOR EACH ROW EXECUTE FUNCTION billjack_transactions_guard();
--> statement-breakpoint
CREATE TRIGGER transactions_no_truncate BEFORE TRUNCATE ON "transactions"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
REVOKE DELETE ON "transactions" FROM billjack_app;
--> statement-breakpoint

-- Accounts: what a transaction relies on stays as it is.
CREATE FUNCTION billjack_payment_accounts_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payment_accounts: accounts are archived, not deleted' USING ERRCODE = 'BJ001';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
     OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW.system_key IS DISTINCT FROM OLD.system_key
     OR NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION 'payment_accounts: id, workspace, kind and currency cannot change'
      USING ERRCODE = 'BJ001';
  END IF;
  IF NEW.iban IS DISTINCT FROM OLD.iban
     AND EXISTS (SELECT 1 FROM transactions WHERE account_id = OLD.id) THEN
    RAISE EXCEPTION 'payment_accounts: the IBAN cannot change once the account has transactions'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER payment_accounts_guard BEFORE UPDATE OR DELETE ON "payment_accounts"
  FOR EACH ROW EXECUTE FUNCTION billjack_payment_accounts_guard();
--> statement-breakpoint
CREATE TRIGGER payment_accounts_no_truncate BEFORE TRUNCATE ON "payment_accounts"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
REVOKE DELETE ON "payment_accounts" FROM billjack_app;
