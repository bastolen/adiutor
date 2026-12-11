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
ALTER TABLE "request_field_option" ADD CONSTRAINT "request_field_option_field_id_request_field_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."request_field"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "request_field_key_idx" ON "request_field" USING btree ("key");--> statement-breakpoint
CREATE UNIQUE INDEX "request_field_name_idx" ON "request_field" USING btree (lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "request_field_position_idx" ON "request_field" USING btree ("position");--> statement-breakpoint
CREATE UNIQUE INDEX "request_field_option_key_idx" ON "request_field_option" USING btree ("field_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "request_field_option_name_idx" ON "request_field_option" USING btree ("field_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "request_field_option_position_idx" ON "request_field_option" USING btree ("field_id","position");