-- Guards of the recurring invoices module (work package 4.1, R-ABO-05, R-ABO-07, R-ABO-08,
-- R-GOBD-01, plan/03-datenmodell.md §4).
-- A template is never deleted and, once ended, never changes again. A run is the record that a
-- scheduled date was billed (or skipped): it is never deleted, keeps its template and date, and
-- once created or skipped only its acknowledgement changes – plus the link to its invoice, which
-- drops when the draft is discarded. The invoice a run points to must be the invoice the
-- invoices module created for exactly this template and date.
-- SQLSTATE BJ001 = "this data cannot be changed" (see kernel_guards).

CREATE FUNCTION billjack_recurring_templates_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  other record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'recurring_templates: a template is ended, never deleted (R-ABO-08)'
      USING ERRCODE = 'BJ001';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN
      RAISE EXCEPTION 'recurring_templates: id and workspace cannot change' USING ERRCODE = 'BJ001';
    END IF;
    IF OLD.status = 'ended' THEN
      RAISE EXCEPTION 'recurring_templates: an ended template cannot change (R-ABO-08)'
        USING ERRCODE = 'BJ001';
    END IF;
    IF NEW.contact_id IS NOT DISTINCT FROM OLD.contact_id THEN
      RETURN NEW;
    END IF;
  END IF;

  -- INSERT, or a new contact: it belongs to the workspace. The lookup runs with the caller's
  -- rights, so a contact of another workspace is not found.
  SELECT workspace_id INTO other FROM contacts WHERE id = NEW.contact_id;
  IF NOT FOUND OR other.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
    RAISE EXCEPTION 'recurring_templates: the contact does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER recurring_templates_guard BEFORE INSERT OR UPDATE OR DELETE ON "recurring_templates"
  FOR EACH ROW EXECUTE FUNCTION billjack_recurring_templates_guard();
--> statement-breakpoint
CREATE TRIGGER recurring_templates_no_truncate BEFORE TRUNCATE ON "recurring_templates"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint

CREATE FUNCTION billjack_recurring_runs_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  other record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'recurring_runs: a run is kept, never deleted (R-ABO-05)'
      USING ERRCODE = 'BJ001';
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- A run first claims its date (UNIQUE template_id, period_start), then does its work.
    IF NEW.status <> 'due' OR NEW.invoice_id IS NOT NULL OR NEW.mail_message_id IS NOT NULL
       OR NEW.acknowledged_at IS NOT NULL THEN
      RAISE EXCEPTION 'recurring_runs: a run starts waiting, without invoice'
        USING ERRCODE = 'BJ001';
    END IF;
    SELECT workspace_id INTO other FROM recurring_templates WHERE id = NEW.template_id;
    IF NOT FOUND OR other.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
      RAISE EXCEPTION 'recurring_runs: the template does not belong to this workspace'
        USING ERRCODE = 'BJ001';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
     OR NEW.template_id IS DISTINCT FROM OLD.template_id
     OR NEW.period_start IS DISTINCT FROM OLD.period_start
     OR NEW.service_period_start IS DISTINCT FROM OLD.service_period_start
     OR NEW.service_period_end IS DISTINCT FROM OLD.service_period_end
     OR NEW.caught_up IS DISTINCT FROM OLD.caught_up OR NEW.trigger IS DISTINCT FROM OLD.trigger
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'recurring_runs: template, date and service period of a run are fixed (R-ABO-05)'
      USING ERRCODE = 'BJ001';
  END IF;
  IF OLD.acknowledged_at IS NOT NULL AND NEW.acknowledged_at IS DISTINCT FROM OLD.acknowledged_at THEN
    RAISE EXCEPTION 'recurring_runs: an acknowledgement is given once' USING ERRCODE = 'BJ001';
  END IF;
  IF OLD.mail_message_id IS NOT NULL AND NEW.mail_message_id IS DISTINCT FROM OLD.mail_message_id THEN
    RAISE EXCEPTION 'recurring_runs: the queued mail of a run is fixed' USING ERRCODE = 'BJ001';
  END IF;
  IF OLD.invoice_id IS NOT NULL AND NEW.invoice_id IS NOT NULL
     AND NEW.invoice_id IS DISTINCT FROM OLD.invoice_id THEN
    RAISE EXCEPTION 'recurring_runs: the invoice of a run is fixed' USING ERRCODE = 'BJ001';
  END IF;

  IF OLD.status IN ('created', 'skipped') THEN
    -- Done: only the acknowledgement – and the link to a discarded draft (ON DELETE SET NULL).
    IF (to_jsonb(NEW) - ARRAY['acknowledged_at', 'invoice_id', 'updated_at'])
       IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['acknowledged_at', 'invoice_id', 'updated_at'])
       OR (NEW.invoice_id IS NOT NULL AND NEW.invoice_id IS DISTINCT FROM OLD.invoice_id) THEN
      RAISE EXCEPTION 'recurring_runs: a created or skipped run cannot change (R-ABO-05)'
        USING ERRCODE = 'BJ001';
    END IF;
    RETURN NEW;
  END IF;

  -- OLD.status is `due` or `failed`.
  IF OLD.status = 'failed' AND NEW.status = 'due' THEN
    RAISE EXCEPTION 'recurring_runs: a failed run does not wait again' USING ERRCODE = 'BJ001';
  END IF;

  IF NEW.invoice_id IS NOT NULL AND NEW.invoice_id IS DISTINCT FROM OLD.invoice_id THEN
    -- The invoice is the one created for exactly this template and date.
    SELECT workspace_id, kind, recurring_template_id, recurring_period_start INTO other
      FROM invoices WHERE id = NEW.invoice_id;
    IF NOT FOUND OR other.workspace_id IS DISTINCT FROM NEW.workspace_id
       OR other.kind <> 'invoice'
       OR other.recurring_template_id IS DISTINCT FROM NEW.template_id
       OR other.recurring_period_start IS DISTINCT FROM NEW.period_start THEN
      RAISE EXCEPTION 'recurring_runs: the invoice was not created for this template and date'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  IF NEW.mail_message_id IS NOT NULL AND NEW.mail_message_id IS DISTINCT FROM OLD.mail_message_id THEN
    SELECT workspace_id, entity_id INTO other FROM mail_messages WHERE id = NEW.mail_message_id;
    IF NOT FOUND OR other.workspace_id IS DISTINCT FROM NEW.workspace_id
       OR other.entity_id IS DISTINCT FROM NEW.invoice_id THEN
      RAISE EXCEPTION 'recurring_runs: the mail does not send the invoice of this run'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER recurring_runs_guard BEFORE INSERT OR UPDATE OR DELETE ON "recurring_runs"
  FOR EACH ROW EXECUTE FUNCTION billjack_recurring_runs_guard();
--> statement-breakpoint
CREATE TRIGGER recurring_runs_no_truncate BEFORE TRUNCATE ON "recurring_runs"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint

-- Invoices created by a template: the template is one of the same workspace, both columns come
-- together, only invoices (never corrections) carry them, and a template bills a date at most
-- once – a second safety net besides the unique run (R-ABO-05).
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_recurring_template_id_recurring_templates_id_fk"
  FOREIGN KEY ("recurring_template_id") REFERENCES "public"."recurring_templates"("id");
--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_recurring_check" CHECK (
  ("recurring_template_id" is null and "recurring_period_start" is null)
  or ("recurring_template_id" is not null and "recurring_period_start" is not null
      and "kind" = 'invoice'));
--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_recurring_period_unique"
  ON "invoices" USING btree ("recurring_template_id", "recurring_period_start")
  WHERE "recurring_template_id" is not null;
--> statement-breakpoint

CREATE FUNCTION billjack_invoices_recurring_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  other record;
BEGIN
  IF NEW.recurring_template_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.recurring_template_id IS NOT DISTINCT FROM OLD.recurring_template_id
     AND NEW.recurring_period_start IS NOT DISTINCT FROM OLD.recurring_period_start THEN
    RETURN NEW;
  END IF;
  SELECT workspace_id INTO other FROM recurring_templates WHERE id = NEW.recurring_template_id;
  IF NOT FOUND OR other.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
    RAISE EXCEPTION 'invoices: the recurring template does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER invoices_recurring_guard BEFORE INSERT OR UPDATE ON "invoices"
  FOR EACH ROW EXECUTE FUNCTION billjack_invoices_recurring_guard();
