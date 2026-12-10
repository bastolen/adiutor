CREATE TABLE "company_hours" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"level" text NOT NULL,
	"counted_minutes" integer NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	CONSTRAINT "company_hours_level_known" CHECK ("company_hours"."level" in ('none', 'usedUp', 'low', 'enough')),
	CONSTRAINT "company_hours_counted_range" CHECK ("company_hours"."counted_minutes" >= 0)
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "hours_emails" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "staff_hours_emails" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "hours_bundle" ADD COLUMN "added_told_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "hours_bundle" ADD COLUMN "expiry_told_for" date;--> statement-breakpoint
ALTER TABLE "company_hours" ADD CONSTRAINT "company_hours_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "company_hours_company_idx" ON "company_hours" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "company_hours_checked_idx" ON "company_hours" USING btree ("checked_at");--> statement-breakpoint
-- Bundles there before the emails about reserved hours start without one (decision 0071): each is
-- taken as told of already, and one whose last day is near (as the job counts days, in the default
-- time zone) as warned of for that day.
UPDATE "hours_bundle" SET "added_told_at" = now();--> statement-breakpoint
UPDATE "hours_bundle" SET "expiry_told_for" = "ends_on" WHERE "ends_on" IS NOT NULL AND "ends_on" <= (now() AT TIME ZONE coalesce((SELECT "value" #>> '{}' FROM "setting" WHERE "key" = 'staff.default_time_zone'), 'UTC'))::date + 30;
