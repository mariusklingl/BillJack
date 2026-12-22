ALTER TABLE "transactions" DROP CONSTRAINT "transactions_origin_check";--> statement-breakpoint
ALTER TABLE "transactions" DROP CONSTRAINT "transactions_original_check";--> statement-breakpoint
ALTER TABLE "invoice_items" DROP CONSTRAINT "invoice_items_discount_check";--> statement-breakpoint
ALTER TABLE "invoices" DROP CONSTRAINT "invoices_total_discount_check";--> statement-breakpoint
ALTER TABLE "invoices" DROP CONSTRAINT "invoices_finalized_complete_check";--> statement-breakpoint
ALTER TABLE "invoices" DROP CONSTRAINT "invoices_correction_check";--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_origin_check" CHECK (("transactions"."import_id" is null and "transactions"."fingerprint" is null and "transactions"."fingerprint_seq" is null and "transactions"."raw" is null)
        or ("transactions"."import_id" is not null and "transactions"."fingerprint" is not null
            and "transactions"."fingerprint_seq" is not null and "transactions"."fingerprint" ~ '^[0-9a-f]{64}$'
            and "transactions"."fingerprint_seq" >= 1 and "transactions"."raw" is not null));--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_original_check" CHECK (("transactions"."original_amount_cents" is null and "transactions"."original_currency" is null and "transactions"."exchange_rate" is null)
        or ("transactions"."original_amount_cents" is not null and "transactions"."original_currency" is not null
            and "transactions"."original_amount_cents" > 0 and "transactions"."original_currency" ~ '^[A-Z]{3}$'));--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_discount_check" CHECK (("invoice_items"."discount_type" is null and "invoice_items"."discount_value" is null)
        or ("invoice_items"."discount_type" is not null and "invoice_items"."discount_value" is not null
            and (("invoice_items"."discount_type" = 'percent' and "invoice_items"."discount_value" between 1 and 10000)
                 or ("invoice_items"."discount_type" = 'amount' and "invoice_items"."discount_value" >= 1))));--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_total_discount_check" CHECK (("invoices"."total_discount_type" is null and "invoices"."total_discount_value" is null)
        or ("invoices"."total_discount_type" is not null and "invoices"."total_discount_value" is not null
            and (("invoices"."total_discount_type" = 'percent' and "invoices"."total_discount_value" between 1 and 10000)
                 or ("invoices"."total_discount_type" = 'amount' and "invoices"."total_discount_value" >= 1))));--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_finalized_complete_check" CHECK ("invoices"."finalized_at" is null
        or ("invoices"."number" is not null and "invoices"."invoice_date" is not null and "invoices"."recipient" is not null
            and "invoices"."issuer" is not null and "invoices"."tax_mode" is not null
            and "invoices"."pdf_file_id" is not null and "invoices"."pdf_sha256" is not null
            and "invoices"."pdf_sha256" ~ '^[0-9a-f]{64}$'
            and "invoices"."retain_until" is not null
            and "invoices"."header_text_resolved" is not null and "invoices"."footer_text_resolved" is not null
            and ("invoices"."service_date" is not null
                 or ("invoices"."service_period_start" is not null and "invoices"."service_period_end" is not null))));--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_correction_check" CHECK (("invoices"."kind" = 'invoice' and "invoices"."corrects_invoice_id" is null and "invoices"."correction_kind" is null)
        or ("invoices"."kind" = 'correction' and "invoices"."corrects_invoice_id" is not null
            and "invoices"."correction_kind" is not null
            and "invoices"."correction_kind" in ('cancellation', 'partial')));