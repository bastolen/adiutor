ALTER TABLE "request" DROP CONSTRAINT "request_via_valid";--> statement-breakpoint
ALTER TABLE "request_entry" DROP CONSTRAINT "request_entry_via_written";--> statement-breakpoint
ALTER TABLE "request_entry" DROP CONSTRAINT "request_entry_via_valid";--> statement-breakpoint
ALTER TABLE "request" ADD CONSTRAINT "request_via_valid" CHECK ("request"."via" in ('email', 'api'));--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_via_written" CHECK ("request_entry"."via" is null or "request_entry"."kind" in ('comment', 'note', 'status', 'time'));--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_via_valid" CHECK ("request_entry"."via" in ('email', 'api'));