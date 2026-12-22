-- R-ABO-05: a service period is billed at most once per template. A run claims its date as
-- `due` (UNIQUE template_id, period_start); it bills when it becomes `created`. At that moment no
-- other run of the template that is not skipped may cover any day of its service period (a run
-- without a period covers its date). A changed rule, start day or interval can therefore never
-- produce a second invoice for the same days – the application skips such a date beforehand
-- (`RECURRING_PERIOD_ALREADY_BILLED`), this guard is the last line.
-- Runs that exist already are not checked again: a run that is done never changes.
CREATE FUNCTION billjack_recurring_runs_period_once() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'created' AND OLD.status IS DISTINCT FROM 'created' THEN
    IF EXISTS (
      SELECT 1 FROM recurring_runs other
       WHERE other.workspace_id = NEW.workspace_id
         AND other.template_id = NEW.template_id
         AND other.id <> NEW.id
         AND other.status <> 'skipped'
         AND daterange(coalesce(other.service_period_start, other.period_start),
                       coalesce(other.service_period_end, other.period_start), '[]')
             && daterange(coalesce(NEW.service_period_start, NEW.period_start),
                          coalesce(NEW.service_period_end, NEW.period_start), '[]')
    ) THEN
      RAISE EXCEPTION 'recurring_runs: this service period of the template is billed already (R-ABO-05)'
        USING ERRCODE = 'BJ001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER recurring_runs_period_once BEFORE UPDATE ON "recurring_runs"
  FOR EACH ROW EXECUTE FUNCTION billjack_recurring_runs_period_once();
