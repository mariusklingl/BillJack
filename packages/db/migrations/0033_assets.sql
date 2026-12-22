CREATE TABLE "fixed_asset_bookings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"allocation_id" uuid NOT NULL,
	"tax_year" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fixed_asset_bookings_year_check" CHECK ("fixed_asset_bookings"."tax_year" between 2000 and 2100)
);
--> statement-breakpoint
ALTER TABLE "fixed_asset_bookings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "fixed_assets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"receipt_id" uuid NOT NULL,
	"receipt_item_id" uuid NOT NULL,
	"cost_cents" bigint NOT NULL,
	"input_tax_cents" bigint,
	"private_share_pct" integer DEFAULT 0 NOT NULL,
	"private_cents" bigint DEFAULT 0 NOT NULL,
	"name" text NOT NULL,
	"acquired_on" date NOT NULL,
	"method" text NOT NULL,
	"useful_life_months" integer,
	"category_id" uuid NOT NULL,
	"note" text,
	"disposed_on" date,
	"disposal_proceeds_cents" bigint,
	"disposal_book_value_cents" bigint,
	"disposal_note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fixed_assets_method_check" CHECK ("fixed_assets"."method" in ('linear', 'gwg', 'one_year_digital')),
	CONSTRAINT "fixed_assets_life_check" CHECK (("fixed_assets"."method" = 'linear' and "fixed_assets"."useful_life_months" is not null and "fixed_assets"."useful_life_months" between 1 and 1200)
        or ("fixed_assets"."method" = 'gwg' and "fixed_assets"."useful_life_months" is null)
        or ("fixed_assets"."method" = 'one_year_digital' and "fixed_assets"."useful_life_months" is not null and "fixed_assets"."useful_life_months" = 12)),
	CONSTRAINT "fixed_assets_cost_check" CHECK ("fixed_assets"."cost_cents" > 0),
	CONSTRAINT "fixed_assets_input_tax_check" CHECK ("fixed_assets"."input_tax_cents" is null or "fixed_assets"."input_tax_cents" between 0 and "fixed_assets"."cost_cents"),
	CONSTRAINT "fixed_assets_private_pct_check" CHECK ("fixed_assets"."private_share_pct" between 0 and 100),
	CONSTRAINT "fixed_assets_private_cents_check" CHECK ("fixed_assets"."private_cents" between 0 and "fixed_assets"."cost_cents"),
	CONSTRAINT "fixed_assets_name_check" CHECK (length("fixed_assets"."name") between 1 and 200),
	CONSTRAINT "fixed_assets_note_check" CHECK ("fixed_assets"."note" is null or length("fixed_assets"."note") between 1 and 1000),
	CONSTRAINT "fixed_assets_disposal_check" CHECK (("fixed_assets"."disposed_on" is null and "fixed_assets"."disposal_proceeds_cents" is null
          and "fixed_assets"."disposal_book_value_cents" is null and "fixed_assets"."disposal_note" is null)
        or ("fixed_assets"."disposed_on" is not null and "fixed_assets"."disposal_proceeds_cents" is not null
          and "fixed_assets"."disposal_book_value_cents" is not null
          and "fixed_assets"."disposal_proceeds_cents" >= 0 and "fixed_assets"."disposal_book_value_cents" >= 0
          and "fixed_assets"."disposed_on" >= "fixed_assets"."acquired_on")),
	CONSTRAINT "fixed_assets_disposal_note_check" CHECK ("fixed_assets"."disposal_note" is null or length("fixed_assets"."disposal_note") between 1 and 1000)
);
--> statement-breakpoint
ALTER TABLE "fixed_assets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "fixed_asset_bookings" ADD CONSTRAINT "fixed_asset_bookings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_asset_bookings" ADD CONSTRAINT "fixed_asset_bookings_asset_id_fixed_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."fixed_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_asset_bookings" ADD CONSTRAINT "fixed_asset_bookings_allocation_id_allocations_id_fk" FOREIGN KEY ("allocation_id") REFERENCES "public"."allocations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_receipt_id_receipts_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."receipts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_receipt_item_id_receipt_items_id_fk" FOREIGN KEY ("receipt_item_id") REFERENCES "public"."receipt_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "fixed_asset_bookings_allocation_unique" ON "fixed_asset_bookings" USING btree ("allocation_id");--> statement-breakpoint
CREATE INDEX "fixed_asset_bookings_workspace_asset_idx" ON "fixed_asset_bookings" USING btree ("workspace_id","asset_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fixed_assets_receipt_item_unique" ON "fixed_assets" USING btree ("workspace_id","receipt_item_id");--> statement-breakpoint
CREATE INDEX "fixed_assets_workspace_receipt_idx" ON "fixed_assets" USING btree ("workspace_id","receipt_id");--> statement-breakpoint
CREATE INDEX "fixed_assets_workspace_acquired_idx" ON "fixed_assets" USING btree ("workspace_id","acquired_on");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "fixed_asset_bookings" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "fixed_assets" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);