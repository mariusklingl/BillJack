-- Guards of the offers module (work package 7.4, R-GOBD-01).
-- A draft is free. A finalized offer is a sent business letter: its content never changes – a
-- changed offer is a new version. Only its status moves on (open → accepted | rejected |
-- superseded, rejected → superseded), the marks of sending and deciding are set once, and the link
-- to the invoice draft of "In Rechnung umwandeln" is set once while accepted (it drops when that
-- draft is discarded: ON DELETE SET NULL). A finalized offer is never deleted; its items are locked.
-- SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards).

CREATE FUNCTION billjack_offers_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY['status', 'sent_at', 'decided_at', 'invoice_id', 'updated_at'];
  other record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.finalized_at IS NOT NULL THEN
      RAISE EXCEPTION 'offers: a finalized offer cannot be deleted' USING ERRCODE = 'BJ001';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' AND (NEW.finalized_at IS NOT NULL OR NEW.status <> 'draft') THEN
    RAISE EXCEPTION 'offers: an offer starts as a draft' USING ERRCODE = 'BJ001';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN
      RAISE EXCEPTION 'offers: id and workspace cannot change' USING ERRCODE = 'BJ001';
    END IF;
    IF OLD.finalized_at IS NOT NULL THEN
      IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable) THEN
        RAISE EXCEPTION 'offers: a finalized offer is immutable' USING ERRCODE = 'BJ001';
      END IF;
      IF NEW.status IS DISTINCT FROM OLD.status
         AND NOT ((OLD.status = 'open' AND NEW.status IN ('accepted', 'rejected', 'superseded'))
                  OR (OLD.status = 'rejected' AND NEW.status = 'superseded')) THEN
        RAISE EXCEPTION 'offers: the status cannot go from % to %', OLD.status, NEW.status
          USING ERRCODE = 'BJ001';
      END IF;
      IF OLD.sent_at IS NOT NULL AND NEW.sent_at IS DISTINCT FROM OLD.sent_at THEN
        RAISE EXCEPTION 'offers: the first sending is marked once' USING ERRCODE = 'BJ001';
      END IF;
      IF OLD.decided_at IS NOT NULL AND NEW.decided_at IS DISTINCT FROM OLD.decided_at THEN
        RAISE EXCEPTION 'offers: a decision is recorded once' USING ERRCODE = 'BJ001';
      END IF;
      IF OLD.invoice_id IS NOT NULL AND NEW.invoice_id IS NOT NULL
         AND NEW.invoice_id IS DISTINCT FROM OLD.invoice_id THEN
        RAISE EXCEPTION 'offers: the invoice of an offer is fixed' USING ERRCODE = 'BJ001';
      END IF;
      IF NEW.invoice_id IS NOT NULL AND NEW.invoice_id IS DISTINCT FROM OLD.invoice_id THEN
        -- The lookup runs with the caller's rights: an invoice of another workspace is not found.
        SELECT workspace_id, kind, finalized_at INTO other FROM invoices WHERE id = NEW.invoice_id;
        IF NOT FOUND OR other.workspace_id IS DISTINCT FROM NEW.workspace_id
           OR other.kind <> 'invoice' THEN
          RAISE EXCEPTION 'offers: the invoice does not belong to this workspace'
            USING ERRCODE = 'BJ001';
        END IF;
      END IF;
      RETURN NEW;
    END IF;
  END IF;

  -- INSERT, or UPDATE of a draft (finalizing included).
  IF NEW.contact_id IS NOT NULL THEN
    SELECT workspace_id INTO other FROM contacts WHERE id = NEW.contact_id;
    IF NOT FOUND OR other.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
      RAISE EXCEPTION 'offers: the contact does not belong to this workspace'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  IF NEW.previous_offer_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.previous_offer_id IS DISTINCT FROM OLD.previous_offer_id) THEN
    SELECT workspace_id, status, version INTO other FROM offers WHERE id = NEW.previous_offer_id;
    IF NOT FOUND OR other.workspace_id IS DISTINCT FROM NEW.workspace_id
       OR other.status NOT IN ('open', 'rejected') OR NEW.version <> other.version + 1 THEN
      RAISE EXCEPTION 'offers: only an open or rejected offer of this workspace gets a new version'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER offers_guard BEFORE INSERT OR UPDATE OR DELETE ON "offers"
  FOR EACH ROW EXECUTE FUNCTION billjack_offers_guard();
--> statement-breakpoint
CREATE TRIGGER offers_no_truncate BEFORE TRUNCATE ON "offers"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint

CREATE FUNCTION billjack_offer_items_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent record;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    SELECT workspace_id, finalized_at INTO parent FROM offers WHERE id = OLD.offer_id FOR SHARE;
    IF FOUND AND parent.finalized_at IS NOT NULL THEN
      RAISE EXCEPTION 'offer_items: the offer is finalized' USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    SELECT workspace_id, finalized_at INTO parent FROM offers WHERE id = NEW.offer_id FOR SHARE;
    IF NOT FOUND OR parent.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
      RAISE EXCEPTION 'offer_items: the offer does not belong to this workspace'
        USING ERRCODE = 'BJ001';
    END IF;
    IF parent.finalized_at IS NOT NULL THEN
      RAISE EXCEPTION 'offer_items: the offer is finalized' USING ERRCODE = 'BJ001';
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER offer_items_guard BEFORE INSERT OR UPDATE OR DELETE ON "offer_items"
  FOR EACH ROW EXECUTE FUNCTION billjack_offer_items_guard();
--> statement-breakpoint
CREATE TRIGGER offer_items_no_truncate BEFORE TRUNCATE ON "offer_items"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
