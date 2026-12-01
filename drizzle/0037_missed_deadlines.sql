ALTER TABLE "request_entry" DROP CONSTRAINT "request_entry_kind_valid";--> statement-breakpoint
ALTER TABLE "webhook" DROP CONSTRAINT "webhook_events_valid";--> statement-breakpoint
CREATE UNIQUE INDEX "request_entry_deadline_idx" ON "request_entry" USING btree ("request_id","to_value") WHERE "request_entry"."kind" = 'deadline';--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_deadline_fits_values" CHECK ("request_entry"."kind" <> 'deadline' or ("request_entry"."to_value" in ('response', 'resolution') and "request_entry"."from_value" is null and "request_entry"."author_id" is null and "request_entry"."author_side" = 'staff' and not "request_entry"."signed_in_as"));--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_kind_valid" CHECK ("request_entry"."kind" in ('comment', 'note', 'status', 'title', 'type', 'priority', 'assignee', 'deadline'));--> statement-breakpoint
ALTER TABLE "webhook" ADD CONSTRAINT "webhook_events_valid" CHECK ("webhook"."events" <@ array['raised', 'reply', 'note', 'status', 'assignee', 'details', 'deadline']::text[] and cardinality("webhook"."events") > 0);--> statement-breakpoint
-- The deadlines that passed before the job that notes them existed count as noted, without a line.
UPDATE "request_deadline" SET "missed_noted_at" = "passed_at" WHERE "passed_at" IS NOT NULL AND "passed_at" <= now() AND "missed_noted_at" IS NULL;
