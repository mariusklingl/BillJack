CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"key" text,
	"name" text NOT NULL,
	"description" text,
	"group_key" text NOT NULL,
	"direction" text NOT NULL,
	"euer_position" text,
	"euer_position_memo" text,
	"allows_direct" boolean DEFAULT true NOT NULL,
	"is_recurring_default" boolean DEFAULT false NOT NULL,
	"default_private_share_pct" integer DEFAULT 0 NOT NULL,
	"required_details" text[] DEFAULT '{}'::text[] NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categories_direction_check" CHECK ("categories"."direction" in ('income', 'expense', 'private_withdrawal', 'private_deposit', 'neutral')),
	CONSTRAINT "categories_group_check" CHECK ("categories"."group_key" in ('income', 'services', 'it', 'office', 'travel', 'marketing', 'advice', 'assets', 'taxes', 'other', 'private', 'neutral')),
	CONSTRAINT "categories_position_check" CHECK (("categories"."direction" = 'neutral') = ("categories"."euer_position" is null)),
	CONSTRAINT "categories_private_share_check" CHECK ("categories"."default_private_share_pct" between 0 and 100),
	CONSTRAINT "categories_system_key_check" CHECK (not "categories"."is_system" or "categories"."key" is not null)
);
--> statement-breakpoint
ALTER TABLE "categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "category_favorites" (
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "category_favorites_user_id_category_id_pk" PRIMARY KEY("user_id","category_id")
);
--> statement-breakpoint
ALTER TABLE "category_favorites" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_favorites" ADD CONSTRAINT "category_favorites_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_favorites" ADD CONSTRAINT "category_favorites_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_favorites" ADD CONSTRAINT "category_favorites_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_workspace_key_unique" ON "categories" USING btree ("workspace_id","key");--> statement-breakpoint
CREATE INDEX "categories_workspace_sort_idx" ON "categories" USING btree ("workspace_id","sort","id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "categories" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "category_favorites" AS PERMISSIVE FOR ALL TO "billjack_app" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);