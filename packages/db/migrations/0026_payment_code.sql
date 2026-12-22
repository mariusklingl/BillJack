ALTER TABLE "invoices" ADD COLUMN "payment_code" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "layout_settings" ADD COLUMN "payment_code" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- R-PAY-01: drafts of invoices take the default of the new setting (on). Finalized invoices and
-- corrections keep false: their stored PDF has no code (R-RE-05).
UPDATE "invoices" SET "payment_code" = true WHERE "finalized_at" IS NULL AND "kind" = 'invoice';
