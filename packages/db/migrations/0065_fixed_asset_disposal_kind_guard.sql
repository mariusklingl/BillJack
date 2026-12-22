-- Guards of the assets module, extended for the kind of a disposal (R-AFA-03, R-EUR-03): the
-- kind and the sale invoice are written once with the disposal, like its other fields. A sale
-- invoice is a finalized invoice (not a correction) of the same workspace; none of its payments
-- may lie in a locked year, because naming it moves them to the line of the disposal. The rest
-- of the function is that of `assets_guards`, unchanged.
-- SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards).

CREATE OR REPLACE FUNCTION billjack_fixed_assets_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  core constant text[] := ARRAY['id', 'workspace_id', 'receipt_id', 'receipt_item_id', 'cost_cents',
                                'input_tax_cents', 'private_share_pct', 'private_cents',
                                'created_by', 'created_at'];
  terms constant text[] := ARRAY['acquired_on', 'method', 'useful_life_months', 'category_id'];
  disposal constant text[] := ARRAY['disposed_on', 'disposal_proceeds_cents',
                                    'disposal_book_value_cents', 'disposal_note',
                                    'disposal_kind', 'disposal_invoice_id'];
  item record;
  category record;
  sold record;
  payment record;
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
    -- A sale invoice: a finalized invoice of the same workspace, no payment of it in a locked
    -- year – its payments move to the line of the disposal (R-EUR-03), a closed year stays.
    IF NEW.disposal_invoice_id IS NOT NULL THEN
      SELECT workspace_id, kind, finalized_at INTO sold FROM invoices WHERE id = NEW.disposal_invoice_id;
      IF NOT FOUND OR sold.workspace_id IS DISTINCT FROM NEW.workspace_id
         OR sold.finalized_at IS NULL OR sold.kind <> 'invoice' THEN
        RAISE EXCEPTION 'fixed_assets: the sale invoice is no finalized invoice of this workspace'
          USING ERRCODE = 'BJ001';
      END IF;
      FOR payment IN
        SELECT DISTINCT extract(year FROM a.recognized_on)::integer AS tax_year
          FROM allocations a
         WHERE a.workspace_id = NEW.workspace_id AND a.invoice_id = NEW.disposal_invoice_id
      LOOP
        PERFORM pg_advisory_xact_lock_shared(billjack_period_lock_key(NEW.workspace_id, payment.tax_year));
        IF EXISTS (SELECT 1 FROM period_locks p
                    WHERE p.workspace_id = NEW.workspace_id AND p.tax_year = payment.tax_year) THEN
          RAISE EXCEPTION 'fixed_assets: a payment of the sale invoice lies in the locked year % (R-ZUO-08)',
            payment.tax_year USING ERRCODE = 'BJ001';
        END IF;
      END LOOP;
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
