ALTER TABLE "fixed_assets" ADD COLUMN "disposal_kind" text;--> statement-breakpoint
ALTER TABLE "fixed_assets" ADD COLUMN "disposal_invoice_id" uuid;--> statement-breakpoint
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_disposal_invoice_id_invoices_id_fk" FOREIGN KEY ("disposal_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "fixed_assets_disposal_invoice_unique" ON "fixed_assets" USING btree ("workspace_id","disposal_invoice_id") WHERE "fixed_assets"."disposal_invoice_id" is not null;--> statement-breakpoint
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_disposal_kind_check" CHECK ("fixed_assets"."disposal_kind" is null
        or ("fixed_assets"."disposal_kind" in ('sale', 'withdrawal', 'scrapped') and "fixed_assets"."disposed_on" is not null
          and ("fixed_assets"."disposal_kind" <> 'scrapped' or "fixed_assets"."disposal_proceeds_cents" = 0)
          and ("fixed_assets"."disposal_kind" <> 'withdrawal' or "fixed_assets"."disposal_proceeds_cents" > 0
            or "fixed_assets"."disposal_note" is not null)));--> statement-breakpoint
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_disposal_invoice_check" CHECK ("fixed_assets"."disposal_invoice_id" is null or "fixed_assets"."disposal_kind" = 'sale');