ALTER TABLE "company_profile" ADD COLUMN "coverage_gap_days" integer DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE "company_profile" ADD COLUMN "stale_import_days" integer DEFAULT 14 NOT NULL;--> statement-breakpoint
ALTER TABLE "company_profile" ADD CONSTRAINT "company_profile_coverage_gap_days_check" CHECK ("company_profile"."coverage_gap_days" between 1 and 90);--> statement-breakpoint
ALTER TABLE "company_profile" ADD CONSTRAINT "company_profile_stale_import_days_check" CHECK ("company_profile"."stale_import_days" between 1 and 180);