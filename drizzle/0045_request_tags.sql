CREATE TABLE "request_tag" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"request_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tag" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"tone" text DEFAULT 'grey' NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone,
	CONSTRAINT "tag_key_form" CHECK ("tag"."key" ~ '^[a-z0-9_]{1,40}$'),
	CONSTRAINT "tag_tone_valid" CHECK ("tag"."tone" in ('grey', 'blue', 'green', 'yellow', 'red', 'purple'))
);
--> statement-breakpoint
ALTER TABLE "request_entry" DROP CONSTRAINT "request_entry_kind_valid";--> statement-breakpoint
ALTER TABLE "webhook" DROP CONSTRAINT "webhook_events_valid";--> statement-breakpoint
ALTER TABLE "request_entry" ADD COLUMN "tag_id" uuid;--> statement-breakpoint
ALTER TABLE "request_tag" ADD CONSTRAINT "request_tag_request_id_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_tag" ADD CONSTRAINT "request_tag_tag_id_tag_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tag"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "request_tag_request_tag_idx" ON "request_tag" USING btree ("request_id","tag_id");--> statement-breakpoint
CREATE INDEX "request_tag_tag_idx" ON "request_tag" USING btree ("tag_id","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tag_key_idx" ON "tag" USING btree ("key");--> statement-breakpoint
CREATE UNIQUE INDEX "tag_name_idx" ON "tag" USING btree (lower("name"));--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_tag_id_tag_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tag"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "request_entry_tag_idx" ON "request_entry" USING btree ("tag_id");--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_tag_fits_values" CHECK (case when "request_entry"."kind" = 'tags' then "request_entry"."tag_id" is not null and "request_entry"."to_value" in ('added', 'removed') and "request_entry"."from_value" is null and "request_entry"."author_side" = 'staff' else "request_entry"."tag_id" is null end);--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_kind_valid" CHECK ("request_entry"."kind" in ('comment', 'note', 'status', 'title', 'type', 'priority', 'assignee', 'deadline', 'time', 'tags'));--> statement-breakpoint
ALTER TABLE "webhook" ADD CONSTRAINT "webhook_events_valid" CHECK ("webhook"."events" <@ array['raised', 'reply', 'note', 'status', 'assignee', 'details', 'deadline', 'time', 'tags']::text[] and cardinality("webhook"."events") > 0);