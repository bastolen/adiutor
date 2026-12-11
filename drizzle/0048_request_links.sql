CREATE TABLE "request_link" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"request_id" uuid NOT NULL,
	"other_request_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "request_link_in_order" CHECK ("request_link"."request_id" < "request_link"."other_request_id")
);
--> statement-breakpoint
ALTER TABLE "request_entry" DROP CONSTRAINT "request_entry_kind_valid";--> statement-breakpoint
ALTER TABLE "webhook" DROP CONSTRAINT "webhook_events_valid";--> statement-breakpoint
ALTER TABLE "request" ADD COLUMN "merged_into_id" uuid;--> statement-breakpoint
ALTER TABLE "request_entry" ADD COLUMN "related_request_id" uuid;--> statement-breakpoint
ALTER TABLE "request_link" ADD CONSTRAINT "request_link_request_id_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_link" ADD CONSTRAINT "request_link_other_request_id_request_id_fk" FOREIGN KEY ("other_request_id") REFERENCES "public"."request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "request_link_pair_idx" ON "request_link" USING btree ("request_id","other_request_id");--> statement-breakpoint
CREATE INDEX "request_link_other_idx" ON "request_link" USING btree ("other_request_id","request_id");--> statement-breakpoint
ALTER TABLE "request" ADD CONSTRAINT "request_merged_into_id_request_id_fk" FOREIGN KEY ("merged_into_id") REFERENCES "public"."request"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_related_request_id_request_id_fk" FOREIGN KEY ("related_request_id") REFERENCES "public"."request"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "request_merged_into_idx" ON "request" USING btree ("merged_into_id");--> statement-breakpoint
CREATE INDEX "request_entry_related_request_idx" ON "request_entry" USING btree ("related_request_id");--> statement-breakpoint
ALTER TABLE "request" ADD CONSTRAINT "request_merged_fits" CHECK ("request"."merged_into_id" is null or ("request"."merged_into_id" <> "request"."id" and "request"."status" = 'cancelled'));--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_related_fits_values" CHECK (case when "request_entry"."kind" = 'link' then "request_entry"."to_value" in ('linked', 'unlinked') and "request_entry"."from_value" is null and "request_entry"."author_side" = 'staff' when "request_entry"."kind" = 'merge' then "request_entry"."to_value" in ('into', 'from') and "request_entry"."from_value" is null and "request_entry"."author_side" = 'staff' else "request_entry"."related_request_id" is null end);--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_kind_valid" CHECK ("request_entry"."kind" in ('comment', 'note', 'status', 'title', 'type', 'priority', 'assignee', 'deadline', 'time', 'tags', 'link', 'merge'));--> statement-breakpoint
ALTER TABLE "webhook" ADD CONSTRAINT "webhook_events_valid" CHECK ("webhook"."events" <@ array['raised', 'reply', 'note', 'status', 'assignee', 'details', 'deadline', 'time', 'tags', 'links']::text[] and cardinality("webhook"."events") > 0);