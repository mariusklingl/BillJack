ALTER TABLE "transactions" ADD COLUMN "late_reason" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_late_reason_check" CHECK ("transactions"."late_reason" is null
        or ("transactions"."import_id" is null and length("transactions"."late_reason") between 1 and 500));