-- Guards of the tax-reserve module (work package 9.4, R-RES-01, R-FRIST-02).
-- Settings and prepayment notices are append-only: a changed rate or a changed notice is a new
-- row, the newest one applies, and what was entered before stays as it was (history).
-- SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards).

CREATE TRIGGER tax_reserve_settings_immutable BEFORE UPDATE OR DELETE ON "tax_reserve_settings"
  FOR EACH ROW EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER tax_reserve_settings_no_truncate BEFORE TRUNCATE ON "tax_reserve_settings"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER tax_prepayment_notices_immutable BEFORE UPDATE OR DELETE ON "tax_prepayment_notices"
  FOR EACH ROW EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
CREATE TRIGGER tax_prepayment_notices_no_truncate BEFORE TRUNCATE ON "tax_prepayment_notices"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON "tax_reserve_settings" FROM billjack_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON "tax_prepayment_notices" FROM billjack_app;
