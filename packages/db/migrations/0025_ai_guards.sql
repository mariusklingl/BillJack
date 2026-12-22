-- Guards of the AI module (work package 7.1, plan/02-architektur.md §7).
-- `ai_calls` is the record of what left the system: never changed, never deleted.
-- `ai_suggestions`: the proposal never changes; a suggestion is decided once (open → accepted,
-- rejected or superseded) and never deleted – the decisions are the basis for learning later.
-- `ai_settings` never moves to another workspace.
-- SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards).

CREATE TRIGGER ai_calls_guard BEFORE UPDATE OR DELETE ON "ai_calls"
  FOR EACH ROW EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER ai_calls_no_truncate BEFORE TRUNCATE ON "ai_calls"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint

CREATE FUNCTION billjack_ai_suggestions_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  decision constant text[] := ARRAY['status', 'decided_at', 'decided_by', 'updated_at'];
  other record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ai_suggestions: a suggestion is kept, never deleted' USING ERRCODE = 'BJ001';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status <> 'open' THEN
      RAISE EXCEPTION 'ai_suggestions: a decided suggestion cannot change' USING ERRCODE = 'BJ001';
    END IF;
    IF (to_jsonb(NEW) - decision) IS DISTINCT FROM (to_jsonb(OLD) - decision) THEN
      RAISE EXCEPTION 'ai_suggestions: only the decision can change' USING ERRCODE = 'BJ001';
    END IF;
    RETURN NEW;
  END IF;

  -- INSERT: a new suggestion is open; its call belongs to the same workspace. The lookup runs
  -- with the caller's rights, so a call of another workspace is not found.
  IF NEW.status <> 'open' THEN
    RAISE EXCEPTION 'ai_suggestions: a suggestion starts open' USING ERRCODE = 'BJ001';
  END IF;
  IF NEW.call_id IS NOT NULL THEN
    SELECT workspace_id INTO other FROM ai_calls WHERE id = NEW.call_id;
    IF NOT FOUND OR other.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
      RAISE EXCEPTION 'ai_suggestions: the call does not belong to this workspace'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER ai_suggestions_guard BEFORE INSERT OR UPDATE OR DELETE ON "ai_suggestions"
  FOR EACH ROW EXECUTE FUNCTION billjack_ai_suggestions_guard();
--> statement-breakpoint
CREATE TRIGGER ai_suggestions_no_truncate BEFORE TRUNCATE ON "ai_suggestions"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint

CREATE FUNCTION billjack_ai_settings_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN
    RAISE EXCEPTION 'ai_settings: id and workspace cannot change' USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER ai_settings_guard BEFORE UPDATE ON "ai_settings"
  FOR EACH ROW EXECUTE FUNCTION billjack_ai_settings_guard();
