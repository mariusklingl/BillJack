-- Guards of the export and migration modules (work package 5.2b).
-- An export job moves queued → running → done | failed and never back. Once it is done (or
-- failed) its result is a record: archive, size, hash, counts and times stay; only the one-time
-- download address and the mark "downloaded" can still be set. A job is never deleted.
-- An import run is a record of what was taken over: append-only.
-- SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards).

CREATE FUNCTION billjack_export_jobs_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  movable constant text[] := ARRAY['ticket_hash', 'ticket_session_id', 'ticket_expires_at',
                                   'downloaded_at', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'export_jobs: a job cannot be deleted' USING ERRCODE = 'BJ001';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
     OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW.year IS DISTINCT FROM OLD.year
     OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'export_jobs: id, workspace, kind, year and requester cannot change'
      USING ERRCODE = 'BJ001';
  END IF;

  IF OLD.status IN ('done', 'failed') THEN
    -- Finished: the result is fixed; the address and "downloaded" may move.
    IF (to_jsonb(NEW) - movable) IS DISTINCT FROM (to_jsonb(OLD) - movable) THEN
      RAISE EXCEPTION 'export_jobs: a finished job cannot change' USING ERRCODE = 'BJ001';
    END IF;
    -- Downloaded is set once.
    IF OLD.downloaded_at IS NOT NULL AND NEW.downloaded_at IS DISTINCT FROM OLD.downloaded_at THEN
      RAISE EXCEPTION 'export_jobs: downloaded_at is set once' USING ERRCODE = 'BJ001';
    END IF;
    -- A failed job has no archive and so no address.
    IF OLD.status = 'failed' AND NEW.ticket_hash IS NOT NULL THEN
      RAISE EXCEPTION 'export_jobs: a failed job has nothing to download' USING ERRCODE = 'BJ001';
    END IF;
    RETURN NEW;
  END IF;

  -- Unfinished: forward only, and nothing to download yet.
  IF NOT ((OLD.status = 'queued' AND NEW.status IN ('queued', 'running', 'failed'))
       OR (OLD.status = 'running' AND NEW.status IN ('running', 'done', 'failed'))) THEN
    RAISE EXCEPTION 'export_jobs: the status only moves forward' USING ERRCODE = 'BJ001';
  END IF;
  IF NEW.ticket_hash IS NOT NULL OR NEW.downloaded_at IS NOT NULL THEN
    RAISE EXCEPTION 'export_jobs: an unfinished job cannot be downloaded' USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER export_jobs_guard BEFORE UPDATE OR DELETE ON "export_jobs"
  FOR EACH ROW EXECUTE FUNCTION billjack_export_jobs_guard();
--> statement-breakpoint
CREATE TRIGGER export_jobs_no_truncate BEFORE TRUNCATE ON "export_jobs"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
REVOKE DELETE, TRUNCATE ON "export_jobs" FROM billjack_app;
--> statement-breakpoint
-- At most one job per kind (and year) is queued or running: two requests at once, one wins.
CREATE UNIQUE INDEX export_jobs_active_unique ON "export_jobs" (workspace_id, kind, coalesce(year, 0))
  WHERE status IN ('queued', 'running');
--> statement-breakpoint

CREATE TRIGGER import_runs_immutable BEFORE UPDATE OR DELETE ON "import_runs"
  FOR EACH ROW EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER import_runs_no_truncate BEFORE TRUNCATE ON "import_runs"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON "import_runs" FROM billjack_app;
