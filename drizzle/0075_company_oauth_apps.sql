ALTER TABLE "oauth_app" ADD COLUMN "audience" text DEFAULT 'everyone' NOT NULL;--> statement-breakpoint
ALTER TABLE "oauth_app" ADD COLUMN "company_id" uuid;--> statement-breakpoint
ALTER TABLE "oauth_app" ADD CONSTRAINT "oauth_app_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "oauth_app_company_idx" ON "oauth_app" USING btree ("company_id");--> statement-breakpoint
ALTER TABLE "oauth_app" ADD CONSTRAINT "oauth_app_audience_valid" CHECK ("oauth_app"."audience" in ('everyone', 'staff', 'company'));--> statement-breakpoint
ALTER TABLE "oauth_app" ADD CONSTRAINT "oauth_app_audience_company" CHECK (("oauth_app"."audience" = 'company') = ("oauth_app"."company_id" is not null));