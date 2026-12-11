CREATE TABLE "request_rating" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"request_id" uuid NOT NULL,
	"stars" smallint NOT NULL,
	"comment" text,
	"rated_by_id" uuid,
	"signed_in_as" boolean DEFAULT false NOT NULL,
	"signed_in_as_staff_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "request_rating_stars_range" CHECK ("request_rating"."stars" between 1 and 5),
	CONSTRAINT "request_rating_comment_length" CHECK ("request_rating"."comment" is null or char_length("request_rating"."comment") between 1 and 1000),
	CONSTRAINT "request_rating_signed_in_as_fits" CHECK ("request_rating"."signed_in_as_staff_id" is null or "request_rating"."signed_in_as")
);
--> statement-breakpoint
ALTER TABLE "request_entry" DROP CONSTRAINT "request_entry_kind_valid";--> statement-breakpoint
ALTER TABLE "webhook" DROP CONSTRAINT "webhook_events_valid";--> statement-breakpoint
ALTER TABLE "request_rating" ADD CONSTRAINT "request_rating_request_id_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_rating" ADD CONSTRAINT "request_rating_rated_by_id_user_id_fk" FOREIGN KEY ("rated_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_rating" ADD CONSTRAINT "request_rating_signed_in_as_staff_id_user_id_fk" FOREIGN KEY ("signed_in_as_staff_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "request_rating_request_idx" ON "request_rating" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "request_rating_rated_by_idx" ON "request_rating" USING btree ("rated_by_id");--> statement-breakpoint
CREATE INDEX "request_rating_signed_in_as_staff_idx" ON "request_rating" USING btree ("signed_in_as_staff_id");--> statement-breakpoint
CREATE INDEX "request_rating_rated_at_idx" ON "request_rating" USING btree ("rated_at");--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_rating_fits_values" CHECK ("request_entry"."kind" <> 'rating' or ("request_entry"."to_value" in ('1', '2', '3', '4', '5') and ("request_entry"."from_value" is null or "request_entry"."from_value" in ('1', '2', '3', '4', '5')) and "request_entry"."author_side" = 'company'));--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_kind_valid" CHECK ("request_entry"."kind" in ('comment', 'note', 'status', 'title', 'type', 'priority', 'assignee', 'deadline', 'time', 'tags', 'field', 'staff_field', 'link', 'merge', 'rating'));--> statement-breakpoint
ALTER TABLE "webhook" ADD CONSTRAINT "webhook_events_valid" CHECK ("webhook"."events" <@ array['raised', 'reply', 'note', 'status', 'assignee', 'details', 'deadline', 'time', 'tags', 'fields', 'links', 'ratings']::text[] and cardinality("webhook"."events") > 0);