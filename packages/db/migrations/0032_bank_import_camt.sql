ALTER TABLE "bank_imports" DROP CONSTRAINT "bank_imports_profile_check";--> statement-breakpoint
ALTER TABLE "payment_accounts" DROP CONSTRAINT "payment_accounts_import_profile_check";--> statement-breakpoint
ALTER TABLE "bank_imports" ADD CONSTRAINT "bank_imports_profile_check" CHECK ("bank_imports"."profile" in ('n26_csv', 'camt053', 'custom_csv'));--> statement-breakpoint
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_import_profile_check" CHECK ("payment_accounts"."import_profile" is null
        or ("payment_accounts"."kind" = 'bank' and "payment_accounts"."import_profile" in ('n26_csv', 'camt053', 'custom_csv')));