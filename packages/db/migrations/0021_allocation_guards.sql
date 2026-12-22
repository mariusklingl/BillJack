-- Guards of the allocation module (R-ZUO-01 … R-ZUO-08, R-GOBD-01, plan/03-datenmodell.md §6, §7).
-- An allocation is a record: written once, never changed or deleted; releasing it is a
-- counter-entry that mirrors it exactly (R-ZUO-06). The sum on a bank line never leaves its
-- amount (R-ZUO-02), and nothing is written into a locked year (R-ZUO-08). The service checks all
-- of this first and answers with a business error; these triggers are the net below.
-- SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards).

-- The key of the advisory lock that serializes "lock a year" with allocations of that year: an
-- allocation takes it shared, locking the year takes it exclusive. So no allocation can slip into
-- a year between "year checked" and "year locked".
CREATE FUNCTION billjack_period_lock_key(workspace uuid, tax_year integer) RETURNS bigint
LANGUAGE sql IMMUTABLE AS $$
  SELECT hashtextextended('billjack.period_lock:' || workspace::text || ':' || tax_year::text, 0)
$$;
--> statement-breakpoint

CREATE FUNCTION billjack_allocations_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  tx record;
  original record;
  doc record;
  total bigint;
  recognized_year integer;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'allocations: an allocation is never changed or deleted; release it by a counter-entry (R-ZUO-06)'
      USING ERRCODE = 'BJ001';
  END IF;

  -- R-ZUO-08: no new allocation and no release in a locked year.
  recognized_year := extract(year FROM NEW.recognized_on)::integer;
  PERFORM pg_advisory_xact_lock_shared(billjack_period_lock_key(NEW.workspace_id, recognized_year));
  IF EXISTS (SELECT 1 FROM period_locks
              WHERE workspace_id = NEW.workspace_id AND tax_year = recognized_year) THEN
    RAISE EXCEPTION 'allocations: the year % is locked (R-ZUO-08)', recognized_year
      USING ERRCODE = 'BJ001';
  END IF;

  -- The bank line, locked: two allocations of the same line are checked one after the other.
  -- The lookups run with the caller's rights, so a row of another workspace is not found.
  IF NEW.transaction_id IS NOT NULL THEN
    SELECT workspace_id, account_id, amount_cents, booking_date, state INTO tx
      FROM transactions WHERE id = NEW.transaction_id FOR UPDATE;
    IF NOT FOUND OR tx.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
      RAISE EXCEPTION 'allocations: the bank line does not belong to this workspace'
        USING ERRCODE = 'BJ001';
    END IF;
    IF tx.account_id IS DISTINCT FROM NEW.account_id THEN
      RAISE EXCEPTION 'allocations: the account is not the one of the bank line'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;

  IF NEW.reverses_allocation_id IS NOT NULL THEN
    -- A counter-entry mirrors its allocation: same line, target, kind and day, opposite amount.
    SELECT * INTO original FROM allocations WHERE id = NEW.reverses_allocation_id;
    IF NOT FOUND OR original.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
      RAISE EXCEPTION 'allocations: the released allocation does not belong to this workspace'
        USING ERRCODE = 'BJ001';
    END IF;
    IF EXISTS (SELECT 1 FROM allocations WHERE reverses_allocation_id = NEW.reverses_allocation_id) THEN
      RAISE EXCEPTION 'allocations: the allocation is already released' USING ERRCODE = 'BJ001';
    END IF;
    IF original.reverses_allocation_id IS NOT NULL THEN
      RAISE EXCEPTION 'allocations: a counter-entry cannot be released' USING ERRCODE = 'BJ001';
    END IF;
    IF original.transaction_id IS DISTINCT FROM NEW.transaction_id
       OR original.account_id IS DISTINCT FROM NEW.account_id
       OR original.target_type IS DISTINCT FROM NEW.target_type
       OR original.invoice_id IS DISTINCT FROM NEW.invoice_id
       OR original.receipt_id IS DISTINCT FROM NEW.receipt_id
       OR original.category_id IS DISTINCT FROM NEW.category_id
       OR original.kind IS DISTINCT FROM NEW.kind
       OR original.recognized_on IS DISTINCT FROM NEW.recognized_on
       OR NEW.amount_cents <> -original.amount_cents THEN
      RAISE EXCEPTION 'allocations: a counter-entry must mirror its allocation (R-ZUO-06)'
        USING ERRCODE = 'BJ001';
    END IF;
  ELSE
    IF NEW.transaction_id IS NOT NULL THEN
      IF tx.state = 'ignored' THEN
        RAISE EXCEPTION 'allocations: the bank line is ignored' USING ERRCODE = 'BJ001';
      END IF;
      -- An allocation carries the sign of its bank line (R-ZUO-03: the kind says payment or refund).
      IF sign(NEW.amount_cents) <> sign(tx.amount_cents) THEN
        RAISE EXCEPTION 'allocations: the amount must have the sign of the bank line'
          USING ERRCODE = 'BJ001';
      END IF;
      -- R-ZUO-07: a day other than the booking day needs a reason.
      IF NEW.recognized_on <> tx.booking_date AND NEW.recognized_reason IS NULL THEN
        RAISE EXCEPTION 'allocations: a recognition day other than the booking day needs a reason (R-ZUO-07)'
          USING ERRCODE = 'BJ001';
      END IF;
    END IF;

    -- The target: finalized documents of this workspace, the right kind of invoice, a category
    -- that allows direct booking (R-ZUO-05).
    IF NEW.invoice_id IS NOT NULL THEN
      SELECT workspace_id, kind, finalized_at INTO doc FROM invoices WHERE id = NEW.invoice_id;
      IF NOT FOUND OR doc.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
        RAISE EXCEPTION 'allocations: the invoice does not belong to this workspace'
          USING ERRCODE = 'BJ001';
      END IF;
      IF doc.finalized_at IS NULL THEN
        RAISE EXCEPTION 'allocations: the invoice is a draft' USING ERRCODE = 'BJ001';
      END IF;
      IF (NEW.kind = 'refund') <> (doc.kind = 'correction') THEN
        RAISE EXCEPTION 'allocations: refunds go to corrections, payments to invoices (R-KOR-05)'
          USING ERRCODE = 'BJ001';
      END IF;
    END IF;
    IF NEW.receipt_id IS NOT NULL THEN
      SELECT workspace_id, finalized_at, cancelled_at INTO doc FROM receipts WHERE id = NEW.receipt_id;
      IF NOT FOUND OR doc.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
        RAISE EXCEPTION 'allocations: the receipt does not belong to this workspace'
          USING ERRCODE = 'BJ001';
      END IF;
      IF doc.finalized_at IS NULL OR doc.cancelled_at IS NOT NULL THEN
        RAISE EXCEPTION 'allocations: the receipt is a draft or cancelled' USING ERRCODE = 'BJ001';
      END IF;
    END IF;
    IF NEW.category_id IS NOT NULL THEN
      SELECT workspace_id, allows_direct INTO doc FROM categories WHERE id = NEW.category_id;
      IF NOT FOUND OR doc.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
        RAISE EXCEPTION 'allocations: the category does not belong to this workspace'
          USING ERRCODE = 'BJ001';
      END IF;
      IF NEW.kind = 'direct' AND NOT doc.allows_direct THEN
        RAISE EXCEPTION 'allocations: the category does not allow direct booking (R-ZUO-05)'
          USING ERRCODE = 'BJ001';
      END IF;
    END IF;
    IF NEW.rule_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM allocation_rules
                        WHERE id = NEW.rule_id AND workspace_id = NEW.workspace_id) THEN
      RAISE EXCEPTION 'allocations: the rule does not belong to this workspace'
        USING ERRCODE = 'BJ001';
    END IF;
    IF NEW.suggestion_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM suggestions
                        WHERE id = NEW.suggestion_id AND workspace_id = NEW.workspace_id) THEN
      RAISE EXCEPTION 'allocations: the suggestion does not belong to this workspace'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;

  -- R-ZUO-02: everything allocated to the bank line stays between 0 and its amount. The line is
  -- locked above, so the sum sees every committed allocation of it.
  IF NEW.transaction_id IS NOT NULL THEN
    SELECT coalesce(sum(amount_cents), 0) + NEW.amount_cents INTO total
      FROM allocations WHERE transaction_id = NEW.transaction_id;
    IF (tx.amount_cents > 0 AND (total < 0 OR total > tx.amount_cents))
       OR (tx.amount_cents < 0 AND (total > 0 OR total < tx.amount_cents)) THEN
      RAISE EXCEPTION 'allocations: the allocations would exceed the bank line (R-ZUO-02)'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER allocations_guard BEFORE INSERT OR UPDATE OR DELETE ON "allocations"
  FOR EACH ROW EXECUTE FUNCTION billjack_allocations_guard();
--> statement-breakpoint
CREATE TRIGGER allocations_no_truncate BEFORE TRUNCATE ON "allocations"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
REVOKE UPDATE, DELETE ON "allocations" FROM billjack_app;
--> statement-breakpoint

-- A suggestion can be re-scored while it is open; once decided it stays as it is – the decision
-- is the learning base. Suggestions are never deleted.
CREATE FUNCTION billjack_suggestions_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY['confidence', 'reason', 'bulk_confirmable', 'status',
                                   'decided_at', 'decided_by', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'suggestions: a suggestion is never deleted' USING ERRCODE = 'BJ001';
  END IF;
  IF OLD.status <> 'open' THEN
    RAISE EXCEPTION 'suggestions: a decided suggestion cannot change' USING ERRCODE = 'BJ001';
  END IF;
  IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'suggestions: only score and decision of a suggestion can change'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER suggestions_guard BEFORE UPDATE OR DELETE ON "suggestions"
  FOR EACH ROW EXECUTE FUNCTION billjack_suggestions_guard();
--> statement-breakpoint
CREATE TRIGGER suggestions_no_truncate BEFORE TRUNCATE ON "suggestions"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
REVOKE DELETE ON "suggestions" FROM billjack_app;
--> statement-breakpoint

-- Rules are archived, never deleted (allocations point to them).
REVOKE DELETE ON "allocation_rules" FROM billjack_app;
--> statement-breakpoint
CREATE TRIGGER allocation_rules_no_delete BEFORE DELETE ON "allocation_rules"
  FOR EACH ROW EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER allocation_rules_no_truncate BEFORE TRUNCATE ON "allocation_rules"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint

-- A locked year stays locked: there is no unlocking (R-ZUO-08). Locking waits for allocations
-- of the year that are still running (advisory lock, see above).
CREATE FUNCTION billjack_period_locks_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(billjack_period_lock_key(NEW.workspace_id, NEW.tax_year));
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER period_locks_guard BEFORE INSERT ON "period_locks"
  FOR EACH ROW EXECUTE FUNCTION billjack_period_locks_guard();
--> statement-breakpoint
CREATE TRIGGER period_locks_immutable BEFORE UPDATE OR DELETE ON "period_locks"
  FOR EACH ROW EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER period_locks_no_truncate BEFORE TRUNCATE ON "period_locks"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
REVOKE UPDATE, DELETE ON "period_locks" FROM billjack_app;
