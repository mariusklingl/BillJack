-- Guards of the coverage confirmations (work package 9.3, R-BANK-07, R-GOBD-01).
-- "No movements from … to …" is written once and never changed or deleted – taking it back is a
-- row of its own. A confirmation belongs to a bank account of its own workspace; a withdrawal names
-- a confirmation of the same account and stretch.
-- SQLSTATE BJ001 = "this data cannot be changed" (see kernel_guards).

CREATE TRIGGER bank_coverage_confirmations_immutable BEFORE UPDATE OR DELETE ON "bank_coverage_confirmations"
  FOR EACH ROW EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER bank_coverage_confirmations_no_truncate BEFORE TRUNCATE ON "bank_coverage_confirmations"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON "bank_coverage_confirmations" FROM billjack_app;
--> statement-breakpoint

-- The lookups run with the caller's rights, so rows of another workspace are not found.
CREATE FUNCTION billjack_bank_coverage_confirmations_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  account record;
  confirmed record;
BEGIN
  SELECT workspace_id, kind INTO account FROM payment_accounts WHERE id = NEW.account_id;
  IF NOT FOUND OR account.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
    RAISE EXCEPTION 'bank_coverage_confirmations: the account does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  IF account.kind <> 'bank' THEN
    RAISE EXCEPTION 'bank_coverage_confirmations: only bank accounts take a confirmation'
      USING ERRCODE = 'BJ001';
  END IF;
  IF NEW.kind = 'withdrawn' AND NEW.withdraws_id IS NOT NULL THEN
    SELECT workspace_id, account_id, kind, from_date, to_date INTO confirmed
      FROM bank_coverage_confirmations WHERE id = NEW.withdraws_id;
    IF NOT FOUND
       OR confirmed.workspace_id IS DISTINCT FROM NEW.workspace_id
       OR confirmed.account_id IS DISTINCT FROM NEW.account_id
       OR confirmed.kind IS DISTINCT FROM 'confirmed'
       OR confirmed.from_date IS DISTINCT FROM NEW.from_date
       OR confirmed.to_date IS DISTINCT FROM NEW.to_date THEN
      RAISE EXCEPTION 'bank_coverage_confirmations: a withdrawal names a confirmation of the same account and stretch'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER bank_coverage_confirmations_guard BEFORE INSERT ON "bank_coverage_confirmations"
  FOR EACH ROW EXECUTE FUNCTION billjack_bank_coverage_confirmations_guard();
