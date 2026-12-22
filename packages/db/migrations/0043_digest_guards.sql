-- Guards of the brief into one's own mailbox (work package 9.5, plan/04-sicherheit.md §10).
-- A setting belongs to one person in one workspace for good, and is never deleted. A run is one
-- brief of one period: a run that was sent or skipped is final, a failed one may be tried again
-- (attempt count goes up by one), none is ever deleted. Both tables only take rows of people who
-- are members of the workspace (workspace_members carries no row-level security; the kernel
-- checks the membership again before every mail).
-- SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards).

CREATE FUNCTION billjack_digest_settings_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'digest_settings: a setting is switched off, never deleted' USING ERRCODE = 'BJ001';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'digest_settings: person and workspace of a setting never change'
        USING ERRCODE = 'BJ001';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM workspace_members
                 WHERE workspace_id = NEW.workspace_id AND user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'digest_settings: the user is not a member of this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER digest_settings_guard BEFORE INSERT OR UPDATE OR DELETE ON "digest_settings"
  FOR EACH ROW EXECUTE FUNCTION billjack_digest_settings_guard();
--> statement-breakpoint
CREATE TRIGGER digest_settings_no_truncate BEFORE TRUNCATE ON "digest_settings"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint

CREATE FUNCTION billjack_digest_runs_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'digest_runs: a run is never deleted' USING ERRCODE = 'BJ001';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.period IS DISTINCT FROM OLD.period
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'digest_runs: person, workspace and period of a run never change'
        USING ERRCODE = 'BJ001';
    END IF;
    IF OLD.status <> 'failed' THEN
      RAISE EXCEPTION 'digest_runs: a brief that was sent or skipped stays as it is'
        USING ERRCODE = 'BJ001';
    END IF;
    IF NEW.attempts IS DISTINCT FROM OLD.attempts + 1 THEN
      RAISE EXCEPTION 'digest_runs: a new try counts exactly one attempt' USING ERRCODE = 'BJ001';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.attempts IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'digest_runs: a run starts with its first attempt' USING ERRCODE = 'BJ001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM workspace_members
                 WHERE workspace_id = NEW.workspace_id AND user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'digest_runs: the user is not a member of this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER digest_runs_guard BEFORE INSERT OR UPDATE OR DELETE ON "digest_runs"
  FOR EACH ROW EXECUTE FUNCTION billjack_digest_runs_guard();
--> statement-breakpoint
CREATE TRIGGER digest_runs_no_truncate BEFORE TRUNCATE ON "digest_runs"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
