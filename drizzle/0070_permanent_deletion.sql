CREATE TABLE "deleted_file" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"attachment_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "webhook_delivery" DROP CONSTRAINT "webhook_delivery_test_has_no_request";--> statement-breakpoint
ALTER TABLE "webhook_delivery" DROP CONSTRAINT "webhook_delivery_request_id_request_id_fk";
--> statement-breakpoint
ALTER TABLE "request_time" ALTER COLUMN "request_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "request_time" ADD COLUMN "deleted_from" text;--> statement-breakpoint
ALTER TABLE "request_time" ADD COLUMN "company_id" uuid;--> statement-breakpoint
ALTER TABLE "request_text_version" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "task_text_version" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "deleted_file_attachment_idx" ON "deleted_file" USING btree ("attachment_id");--> statement-breakpoint
CREATE INDEX "deleted_file_created_at_idx" ON "deleted_file" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "request_time" ADD CONSTRAINT "request_time_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_delivery" ADD CONSTRAINT "webhook_delivery_request_id_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."request"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "request_time_company_idx" ON "request_time" USING btree ("company_id");--> statement-breakpoint
ALTER TABLE "request_time" ADD CONSTRAINT "request_time_deleted_from_valid" CHECK ("request_time"."deleted_from" in ('company', 'internal'));--> statement-breakpoint
ALTER TABLE "request_time" ADD CONSTRAINT "request_time_deleted_from_fits" CHECK (("request_time"."request_id" is null) = ("request_time"."deleted_from" is not null));--> statement-breakpoint
ALTER TABLE "request_time" ADD CONSTRAINT "request_time_company_fits" CHECK ("request_time"."company_id" is null or coalesce("request_time"."deleted_from" = 'company', false));--> statement-breakpoint
ALTER TABLE "request_text_version" ADD CONSTRAINT "request_text_version_deleted_fits" CHECK ("request_text_version"."deleted_at" is null or "request_text_version"."body" = '');--> statement-breakpoint
ALTER TABLE "task_text_version" ADD CONSTRAINT "task_text_version_deleted_fits" CHECK ("task_text_version"."deleted_at" is null or "task_text_version"."body" = '');--> statement-breakpoint
ALTER TABLE "webhook_delivery" ADD CONSTRAINT "webhook_delivery_test_has_no_request" CHECK (not "webhook_delivery"."test" or "webhook_delivery"."request_id" is null);