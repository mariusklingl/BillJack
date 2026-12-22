-- Guards added after the security review (SQLSTATE BJ001 = "this data cannot be changed",
-- see 0002_kernel_guards).

-- 1. Categories (R-EUR-02, R-GOBD-10). The EÜR position and the direction of a category decide
-- in which line of the EÜR its bookings appear. Once a booking uses the category – a direct
-- booking, an item of a finalized receipt, a fixed asset – both stay as they are: changing them
-- would move past bookings, even those of a closed year, into another line. A different
-- position needs a new category.
CREATE FUNCTION billjack_categories_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN
    RAISE EXCEPTION 'categories: id and workspace cannot change' USING ERRCODE = 'BJ001';
  END IF;
  IF NEW.euer_position IS DISTINCT FROM OLD.euer_position
     OR NEW.direction IS DISTINCT FROM OLD.direction THEN
    IF EXISTS (SELECT 1 FROM allocations WHERE category_id = OLD.id)
       OR EXISTS (SELECT 1 FROM fixed_assets WHERE category_id = OLD.id)
       OR EXISTS (
         SELECT 1 FROM receipt_items i JOIN receipts r ON r.id = i.receipt_id
         WHERE i.category_id = OLD.id AND r.status <> 'draft') THEN
      RAISE EXCEPTION 'categories: the position of a category in use cannot change (R-EUR-02)'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER categories_guard BEFORE UPDATE ON "categories"
  FOR EACH ROW EXECUTE FUNCTION billjack_categories_guard();
--> statement-breakpoint

-- 2. The head of the audit chain (R-GOBD-01). It starts at zero, moves forward one entry at a
-- time and is never removed: without it the log would start again at entry 1 and stop at the
-- first conflict, and the check of the chain would have nothing to compare the last entry with.
CREATE FUNCTION billjack_audit_chain_heads_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.last_seq <> 0 THEN
      RAISE EXCEPTION 'audit_chain_heads: a chain starts at zero' USING ERRCODE = 'BJ001';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN
    RAISE EXCEPTION 'audit_chain_heads: the workspace cannot change' USING ERRCODE = 'BJ001';
  END IF;
  IF NEW.last_seq <> OLD.last_seq + 1 THEN
    RAISE EXCEPTION 'audit_chain_heads: the chain moves forward one entry at a time'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audit_chain_heads_guard BEFORE INSERT OR UPDATE ON "audit_chain_heads"
  FOR EACH ROW EXECUTE FUNCTION billjack_audit_chain_heads_guard();
--> statement-breakpoint
CREATE TRIGGER audit_chain_heads_no_truncate BEFORE TRUNCATE ON "audit_chain_heads"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
REVOKE DELETE ON "audit_chain_heads" FROM billjack_app;
--> statement-breakpoint

-- 3. Offers. The link from a finalized offer to its invoice drops only together with that
-- invoice (a discarded draft: ON DELETE SET NULL). While the invoice exists the link stays, so
-- it cannot be emptied and pointed at another invoice in two steps.
CREATE FUNCTION billjack_offers_invoice_link_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.finalized_at IS NOT NULL AND OLD.invoice_id IS NOT NULL AND NEW.invoice_id IS NULL
     AND EXISTS (SELECT 1 FROM invoices WHERE id = OLD.invoice_id) THEN
    RAISE EXCEPTION 'offers: the invoice of an offer is fixed' USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER offers_invoice_link_guard BEFORE UPDATE OF invoice_id ON "offers"
  FOR EACH ROW EXECUTE FUNCTION billjack_offers_invoice_link_guard();
--> statement-breakpoint

-- 4. Security events. The application removes them only after the retention period (180 days).
-- The database refuses to delete a young one: whoever takes over the application cannot wipe
-- the traces of the last weeks. They cannot be emptied in one go either.
CREATE FUNCTION billjack_security_events_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.occurred_at > now() - interval '30 days' THEN
    RAISE EXCEPTION 'security_events: an event of the last 30 days cannot be deleted'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER security_events_guard BEFORE DELETE ON "security_events"
  FOR EACH ROW EXECUTE FUNCTION billjack_security_events_guard();
--> statement-breakpoint
CREATE TRIGGER security_events_no_truncate BEFORE TRUNCATE ON "security_events"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
