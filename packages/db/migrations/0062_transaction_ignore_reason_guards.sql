-- Ignoring a bank line needs a reason (R-EUR-05, review 6.2 F9). A transaction stays immutable
-- (R-BANK-05); besides open amount, state and note only the reason of ignoring and its text may
-- change – they are set with `state = 'ignored'` and cleared when the line is taken back.
-- SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards).

CREATE OR REPLACE FUNCTION billjack_transactions_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY['open_cents', 'state', 'ignore_reason', 'ignore_note', 'note',
                                   'updated_at'];
  account record;
  import record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'transactions: a transaction cannot be deleted (R-BANK-05)'
      USING ERRCODE = 'BJ001';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable) THEN
      RAISE EXCEPTION 'transactions: only open amount, state, reason of ignoring and note can change (R-BANK-05)'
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

-- Lines ignored before a reason was asked keep their state, with the reason `legacy`.
UPDATE "transactions" SET "ignore_reason" = 'legacy'
  WHERE "state" = 'ignored' AND "ignore_reason" IS NULL;
--> statement-breakpoint

-- The reason is there exactly while the line is ignored.
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_ignore_state_check"
  CHECK (("state" = 'ignored') = ("ignore_reason" is not null));
