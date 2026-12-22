-- Guards of the assets module (R-AFA-01 … R-AFA-03, R-ZUO-08, plan/03-datenmodell.md §7a).
-- An asset is made from an item of a finalized, not cancelled expense receipt and copies its
-- amount and private share; these core fields never change. Its terms (day, method, useful life,
-- category) change only while no depreciation of it lies in a locked year; a disposal is written
-- once and never in a locked year; after it only name and note change. An asset with booked
-- depreciation is never removed. A link to a depreciation allocation is never changed or deleted.
-- Every check of a year takes the shared advisory lock of that year, like an allocation does
-- (0021_allocation_guards): locking a year waits for it, and nothing slips into a year between
-- "year checked" and "year locked". The service checks all of this first and answers with a
-- business error; these triggers are the net below.
-- SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards).

-- R-ZUO-08: refuses when the year of the day is locked (and holds the year's shared lock).
CREATE FUNCTION billjack_assets_require_open_year(workspace uuid, day date, what text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  the_year integer := extract(year FROM day)::integer;
BEGIN
  PERFORM pg_advisory_xact_lock_shared(billjack_period_lock_key(workspace, the_year));
  IF EXISTS (SELECT 1 FROM period_locks p WHERE p.workspace_id = workspace AND p.tax_year = the_year) THEN
    RAISE EXCEPTION 'fixed_assets: % – the year % is locked (R-ZUO-08)', what, the_year
      USING ERRCODE = 'BJ001';
  END IF;
END;
$$;
--> statement-breakpoint

-- The payment of the item is taken out of the EÜR while the asset exists (its depreciation
-- counts instead). So an asset may only appear or disappear while no payment of its receipt lies
-- in a locked year – a closed year must stay as it was closed.
CREATE FUNCTION billjack_assets_require_open_payments(workspace uuid, receipt uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  payment record;
BEGIN
  FOR payment IN
    SELECT DISTINCT extract(year FROM a.recognized_on)::integer AS tax_year
      FROM allocations a
     WHERE a.workspace_id = workspace AND a.receipt_id = receipt AND a.kind = 'payment'
  LOOP
    PERFORM pg_advisory_xact_lock_shared(billjack_period_lock_key(workspace, payment.tax_year));
    IF EXISTS (SELECT 1 FROM period_locks p
                WHERE p.workspace_id = workspace AND p.tax_year = payment.tax_year) THEN
      RAISE EXCEPTION 'fixed_assets: a payment of the receipt lies in the locked year % (R-ZUO-08)',
        payment.tax_year USING ERRCODE = 'BJ001';
    END IF;
  END LOOP;
END;
$$;
--> statement-breakpoint

CREATE FUNCTION billjack_fixed_assets_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  core constant text[] := ARRAY['id', 'workspace_id', 'receipt_id', 'receipt_item_id', 'cost_cents',
                                'input_tax_cents', 'private_share_pct', 'private_cents',
                                'created_by', 'created_at'];
  terms constant text[] := ARRAY['acquired_on', 'method', 'useful_life_months', 'category_id'];
  disposal constant text[] := ARRAY['disposed_on', 'disposal_proceeds_cents',
                                    'disposal_book_value_cents', 'disposal_note'];
  item record;
  category record;
  terms_changed boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM fixed_asset_bookings WHERE asset_id = OLD.id) THEN
      RAISE EXCEPTION 'fixed_assets: an asset with booked depreciation is never removed'
        USING ERRCODE = 'BJ001';
    END IF;
    IF OLD.disposed_on IS NOT NULL THEN
      RAISE EXCEPTION 'fixed_assets: a disposed asset is never removed' USING ERRCODE = 'BJ001';
    END IF;
    PERFORM billjack_assets_require_open_year(OLD.workspace_id, OLD.acquired_on, 'removing');
    PERFORM billjack_assets_require_open_payments(OLD.workspace_id, OLD.receipt_id);
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.disposed_on IS NOT NULL THEN
      RAISE EXCEPTION 'fixed_assets: a new asset is not disposed' USING ERRCODE = 'BJ001';
    END IF;
    -- The item, its receipt: same workspace, finalized, not cancelled, an expense; the amounts
    -- are copied exactly. The lookups run with the caller's rights.
    SELECT i.workspace_id, i.receipt_id, i.amount_cents, i.private_share_pct, i.private_cents,
           r.workspace_id AS receipt_workspace, r.direction, r.finalized_at, r.cancelled_at
      INTO item
      FROM receipt_items i JOIN receipts r ON r.id = i.receipt_id
     WHERE i.id = NEW.receipt_item_id;
    IF NOT FOUND OR item.workspace_id IS DISTINCT FROM NEW.workspace_id
       OR item.receipt_workspace IS DISTINCT FROM NEW.workspace_id
       OR item.receipt_id IS DISTINCT FROM NEW.receipt_id THEN
      RAISE EXCEPTION 'fixed_assets: the receipt item does not belong to this workspace'
        USING ERRCODE = 'BJ001';
    END IF;
    IF item.finalized_at IS NULL OR item.cancelled_at IS NOT NULL OR item.direction <> 'expense' THEN
      RAISE EXCEPTION 'fixed_assets: only an item of a finalized expense receipt becomes an asset (R-AFA-01)'
        USING ERRCODE = 'BJ001';
    END IF;
    IF item.amount_cents IS DISTINCT FROM NEW.cost_cents
       OR item.private_share_pct IS DISTINCT FROM NEW.private_share_pct
       OR item.private_cents IS DISTINCT FROM NEW.private_cents THEN
      RAISE EXCEPTION 'fixed_assets: cost and private share are those of the receipt item (R-AFA-01)'
        USING ERRCODE = 'BJ001';
    END IF;
    PERFORM billjack_assets_require_open_payments(NEW.workspace_id, NEW.receipt_id);
    terms_changed := true;
  ELSE
    IF (to_jsonb(NEW) - (terms || disposal || ARRAY['name', 'note', 'updated_at']))
       IS DISTINCT FROM (to_jsonb(OLD) - (terms || disposal || ARRAY['name', 'note', 'updated_at'])) THEN
      RAISE EXCEPTION 'fixed_assets: the core fields of an asset never change (%)',
        array_to_string(core, ', ') USING ERRCODE = 'BJ001';
    END IF;
    IF OLD.disposed_on IS NOT NULL THEN
      IF (to_jsonb(NEW) - ARRAY['name', 'note', 'updated_at'])
         IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['name', 'note', 'updated_at']) THEN
        RAISE EXCEPTION 'fixed_assets: a disposed asset changes no more (R-AFA-03)'
          USING ERRCODE = 'BJ001';
      END IF;
      RETURN NEW;
    END IF;
    terms_changed := NEW.acquired_on IS DISTINCT FROM OLD.acquired_on
      OR NEW.method IS DISTINCT FROM OLD.method
      OR NEW.useful_life_months IS DISTINCT FROM OLD.useful_life_months
      OR NEW.category_id IS DISTINCT FROM OLD.category_id;
    IF terms_changed THEN
      -- No booking of the asset may lie in a locked year.
      IF EXISTS (SELECT 1 FROM fixed_asset_bookings b
                   JOIN period_locks p ON p.workspace_id = b.workspace_id AND p.tax_year = b.tax_year
                  WHERE b.asset_id = OLD.id) THEN
        RAISE EXCEPTION 'fixed_assets: depreciation of the asset lies in a locked year (R-ZUO-08)'
          USING ERRCODE = 'BJ001';
      END IF;
      PERFORM billjack_assets_require_open_year(OLD.workspace_id, OLD.acquired_on, 'changing');
    END IF;
    IF NEW.disposed_on IS NOT NULL THEN
      PERFORM billjack_assets_require_open_year(NEW.workspace_id, NEW.disposed_on, 'disposing');
    END IF;
  END IF;

  IF terms_changed THEN
    PERFORM billjack_assets_require_open_year(NEW.workspace_id, NEW.acquired_on, 'acquiring');
    SELECT workspace_id, direction INTO category FROM categories WHERE id = NEW.category_id;
    IF NOT FOUND OR category.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
      RAISE EXCEPTION 'fixed_assets: the category does not belong to this workspace'
        USING ERRCODE = 'BJ001';
    END IF;
    IF category.direction <> 'expense' THEN
      RAISE EXCEPTION 'fixed_assets: depreciation is booked on an expense category'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER fixed_assets_guard BEFORE INSERT OR UPDATE OR DELETE ON "fixed_assets"
  FOR EACH ROW EXECUTE FUNCTION billjack_fixed_assets_guard();
--> statement-breakpoint
CREATE TRIGGER fixed_assets_no_truncate BEFORE TRUNCATE ON "fixed_assets"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint

-- A link names a depreciation allocation of the same workspace and the year it counts in.
CREATE FUNCTION billjack_fixed_asset_bookings_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  booked record;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'fixed_asset_bookings: a booking is never changed or deleted'
      USING ERRCODE = 'BJ001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM fixed_assets WHERE id = NEW.asset_id AND workspace_id = NEW.workspace_id) THEN
    RAISE EXCEPTION 'fixed_asset_bookings: the asset does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  SELECT workspace_id, kind, recognized_on INTO booked FROM allocations WHERE id = NEW.allocation_id;
  IF NOT FOUND OR booked.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
    RAISE EXCEPTION 'fixed_asset_bookings: the allocation does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  IF booked.kind <> 'depreciation' THEN
    RAISE EXCEPTION 'fixed_asset_bookings: only a depreciation is linked to an asset'
      USING ERRCODE = 'BJ001';
  END IF;
  IF extract(year FROM booked.recognized_on)::integer <> NEW.tax_year THEN
    RAISE EXCEPTION 'fixed_asset_bookings: the year is the one of the allocation'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER fixed_asset_bookings_guard BEFORE INSERT OR UPDATE OR DELETE ON "fixed_asset_bookings"
  FOR EACH ROW EXECUTE FUNCTION billjack_fixed_asset_bookings_guard();
--> statement-breakpoint
CREATE TRIGGER fixed_asset_bookings_no_truncate BEFORE TRUNCATE ON "fixed_asset_bookings"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
REVOKE UPDATE, DELETE ON "fixed_asset_bookings" FROM billjack_app;
