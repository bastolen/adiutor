ALTER TABLE "request" ADD COLUMN "via" text;--> statement-breakpoint
ALTER TABLE "request" ADD CONSTRAINT "request_via_valid" CHECK ("request"."via" in ('email'));