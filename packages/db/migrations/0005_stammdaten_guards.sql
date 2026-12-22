-- Append-only tables of the master data (R-GOBD-10): the change log of the settings and the
-- tax status time series. A wrong entry is corrected by a new one, never by changing a row.
-- Same guard as in 0002_kernel_guards: triggers bind the owner too, REVOKE is the second line.

CREATE TRIGGER settings_changes_immutable BEFORE UPDATE OR DELETE ON "settings_changes"
  FOR EACH ROW EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER settings_changes_no_truncate BEFORE TRUNCATE ON "settings_changes"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER tax_status_periods_immutable BEFORE UPDATE OR DELETE ON "tax_status_periods"
  FOR EACH ROW EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER tax_status_periods_no_truncate BEFORE TRUNCATE ON "tax_status_periods"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
REVOKE UPDATE, DELETE ON "settings_changes" FROM billjack_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON "tax_status_periods" FROM billjack_app;
