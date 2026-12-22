-- Guards of the activities (work package 4.4, R-GOBD-01, PLT-06): an activity is what happened,
-- written once from an event – never changed and never deleted. The contact it shows on must
-- belong to the same workspace. The search index is derived data and has no guard: it is
-- replaced and rebuilt freely, and row-level security keeps it inside its workspace.
-- SQLSTATE BJ001 = "this data cannot be changed" (see kernel_guards).

CREATE FUNCTION billjack_activities_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  other record;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'activities: an activity is never changed or deleted' USING ERRCODE = 'BJ001';
  END IF;
  IF NEW.contact_id IS NOT NULL THEN
    -- The lookup runs with the caller's rights: a contact of another workspace is not found.
    SELECT workspace_id INTO other FROM contacts WHERE id = NEW.contact_id;
    IF NOT FOUND OR other.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
      RAISE EXCEPTION 'activities: the contact does not belong to this workspace'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER activities_guard BEFORE INSERT OR UPDATE OR DELETE ON "activities"
  FOR EACH ROW EXECUTE FUNCTION billjack_activities_guard();
--> statement-breakpoint
CREATE TRIGGER activities_no_truncate BEFORE TRUNCATE ON "activities"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
