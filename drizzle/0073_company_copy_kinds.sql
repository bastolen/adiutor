ALTER TABLE "company_copy" DROP CONSTRAINT "company_copy_stage_valid";--> statement-breakpoint
DROP INDEX "company_copy_making_idx";--> statement-breakpoint
ALTER TABLE "company_copy" ADD COLUMN "kind" text DEFAULT 'company' NOT NULL;--> statement-breakpoint
ALTER TABLE "company_copy" ADD COLUMN "project_key" text;--> statement-breakpoint
ALTER TABLE "company_copy" ADD COLUMN "tasks" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "company_copy_making_idx" ON "company_copy" USING btree ("company_id","kind") WHERE "company_copy"."state" = 'making';--> statement-breakpoint
ALTER TABLE "company_copy" ADD CONSTRAINT "company_copy_kind_valid" CHECK ("company_copy"."kind" in ('company', 'staff'));--> statement-breakpoint
ALTER TABLE "company_copy" ADD CONSTRAINT "company_copy_stage_valid" CHECK ("company_copy"."stage" in ('requests', 'projects', 'people', 'hours', 'about'));