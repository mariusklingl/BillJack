-- Guards that keep immutable data immutable (plan/04-sicherheit.md §7, R-GOBD-01, R-NUM-04).
-- Triggers also bind the table owner; the REVOKEs below are a second line for the app role.
-- SQLSTATE BJ001 = "this data cannot be changed"; the API maps it to a stable error code.

CREATE FUNCTION billjack_forbid_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'table "%" is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'BJ001';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audit_log_immutable BEFORE UPDATE OR DELETE ON "audit_log"
  FOR EACH ROW EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON "audit_log"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER files_immutable BEFORE UPDATE OR DELETE ON "files"
  FOR EACH ROW EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER files_no_truncate BEFORE TRUNCATE ON "files"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER outbox_events_no_delete BEFORE DELETE ON "outbox_events"
  FOR EACH ROW EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER number_sequences_no_delete BEFORE DELETE ON "number_sequences"
  FOR EACH ROW EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint

-- An event is a fact: after it is written, only the delivery mark may be set.
CREATE FUNCTION billjack_outbox_events_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - 'dispatched_at') IS DISTINCT FROM (to_jsonb(OLD) - 'dispatched_at') THEN
    RAISE EXCEPTION 'outbox_events: only dispatched_at may change' USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER outbox_events_guard BEFORE UPDATE ON "outbox_events"
  FOR EACH ROW EXECUTE FUNCTION billjack_outbox_events_guard();
--> statement-breakpoint

-- R-NUM-04: the next number of a range can only grow.
CREATE FUNCTION billjack_number_sequences_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id OR NEW.type IS DISTINCT FROM OLD.type THEN
    RAISE EXCEPTION 'number_sequences: workspace and type cannot change' USING ERRCODE = 'BJ001';
  END IF;
  IF NEW.next_value < OLD.next_value THEN
    RAISE EXCEPTION 'number_sequences: next_value can only grow (R-NUM-04)' USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER number_sequences_guard BEFORE UPDATE ON "number_sequences"
  FOR EACH ROW EXECUTE FUNCTION billjack_number_sequences_guard();
--> statement-breakpoint

REVOKE UPDATE, DELETE ON "audit_log" FROM billjack_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON "files" FROM billjack_app;
--> statement-breakpoint
REVOKE DELETE ON "outbox_events" FROM billjack_app;
--> statement-breakpoint
REVOKE DELETE ON "number_sequences" FROM billjack_app;
--> statement-breakpoint
REVOKE UPDATE ON "security_events" FROM billjack_app;
