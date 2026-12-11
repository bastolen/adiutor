CREATE TABLE "request_field" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"kind" text NOT NULL,
	"filled_by" text NOT NULL,
	"required" boolean DEFAULT false NOT NULL,
	"multiple" boolean DEFAULT false NOT NULL,
	"placement" text DEFAULT 'details' NOT NULL,
	"position" integer NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone,
	CONSTRAINT "request_field_key_form" CHECK ("request_field"."key" ~ '^[a-z0-9_]{1,40}$'),
	CONSTRAINT "request_field_kind_valid" CHECK ("request_field"."kind" in ('short_text', 'long_text', 'number', 'date', 'choice', 'yes_no')),
	CONSTRAINT "request_field_filled_by_valid" CHECK ("request_field"."filled_by" in ('company', 'staff')),
	CONSTRAINT "request_field_placement_valid" CHECK ("request_field"."placement" in ('details', 'card')),
	CONSTRAINT "request_field_required_fits" CHECK (not "request_field"."required" or "request_field"."filled_by" = 'company'),
	CONSTRAINT "request_field_multiple_fits" CHECK (not "request_field"."multiple" or "request_field"."kind" = 'choice')
);
--> statement-breakpoint
CREATE TABLE "request_field_option" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"field_id" uuid NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "request_field_option_key_form" CHECK ("request_field_option"."key" ~ '^[a-z0-9_]{1,40}$')
);
--> statement-breakpoint
CREATE TABLE "request_field_choice" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"request_id" uuid NOT NULL,
	"field_id" uuid NOT NULL,
	"option_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "request_field_value" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"request_id" uuid NOT NULL,
	"field_id" uuid NOT NULL,
	"text_value" text,
	"number_value" numeric(19, 4),
	"date_value" date,
	"boolean_value" boolean,
	CONSTRAINT "request_field_value_one_value" CHECK (num_nonnulls("request_field_value"."text_value", "request_field_value"."number_value", "request_field_value"."date_value", "request_field_value"."boolean_value") = 1)
);
--> statement-breakpoint
ALTER TABLE "request_entry" DROP CONSTRAINT "request_entry_kind_fits_values";--> statement-breakpoint
ALTER TABLE "request_entry" DROP CONSTRAINT "request_entry_kind_valid";--> statement-breakpoint
ALTER TABLE "webhook" DROP CONSTRAINT "webhook_events_valid";--> statement-breakpoint
ALTER TABLE "request_entry" ADD COLUMN "field_id" uuid;--> statement-breakpoint
ALTER TABLE "request_field_option" ADD CONSTRAINT "request_field_option_field_id_request_field_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."request_field"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_field_choice" ADD CONSTRAINT "request_field_choice_request_id_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_field_choice" ADD CONSTRAINT "request_field_choice_field_id_request_field_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."request_field"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_field_choice" ADD CONSTRAINT "request_field_choice_option_id_request_field_option_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."request_field_option"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_field_value" ADD CONSTRAINT "request_field_value_request_id_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_field_value" ADD CONSTRAINT "request_field_value_field_id_request_field_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."request_field"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "request_field_key_idx" ON "request_field" USING btree ("key");--> statement-breakpoint
CREATE UNIQUE INDEX "request_field_name_idx" ON "request_field" USING btree (lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "request_field_position_idx" ON "request_field" USING btree ("position");--> statement-breakpoint
CREATE UNIQUE INDEX "request_field_option_key_idx" ON "request_field_option" USING btree ("field_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "request_field_option_name_idx" ON "request_field_option" USING btree ("field_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "request_field_option_position_idx" ON "request_field_option" USING btree ("field_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "request_field_choice_request_idx" ON "request_field_choice" USING btree ("request_id","option_id");--> statement-breakpoint
CREATE INDEX "request_field_choice_field_idx" ON "request_field_choice" USING btree ("field_id");--> statement-breakpoint
CREATE INDEX "request_field_choice_option_idx" ON "request_field_choice" USING btree ("option_id");--> statement-breakpoint
CREATE UNIQUE INDEX "request_field_value_request_idx" ON "request_field_value" USING btree ("request_id","field_id");--> statement-breakpoint
CREATE INDEX "request_field_value_field_idx" ON "request_field_value" USING btree ("field_id");--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_field_id_request_field_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."request_field"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "request_entry_field_idx" ON "request_entry" USING btree ("field_id");--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_field_fits_values" CHECK (case when "request_entry"."kind" in ('field', 'staff_field') then "request_entry"."field_id" is not null and ("request_entry"."from_value" is not null or "request_entry"."to_value" is not null) and ("request_entry"."kind" = 'field' or "request_entry"."author_side" = 'staff') else "request_entry"."field_id" is null end);--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_kind_fits_values" CHECK (("request_entry"."kind" in ('comment', 'note')) = ("request_entry"."body" is not null) and ("request_entry"."kind" in ('field', 'staff_field') or ("request_entry"."kind" in ('comment', 'note')) = ("request_entry"."to_value" is null)));--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_kind_valid" CHECK ("request_entry"."kind" in ('comment', 'note', 'status', 'title', 'type', 'priority', 'assignee', 'deadline', 'time', 'tags', 'field', 'staff_field', 'link', 'merge'));--> statement-breakpoint
ALTER TABLE "webhook" ADD CONSTRAINT "webhook_events_valid" CHECK ("webhook"."events" <@ array['raised', 'reply', 'note', 'status', 'assignee', 'details', 'deadline', 'time', 'tags', 'fields', 'links']::text[] and cardinality("webhook"."events") > 0);