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
CREATE UNIQUE INDEX "tag_key_idx" ON "tag" USING btree ("key");--> statement-breakpoint
CREATE UNIQUE INDEX "tag_name_idx" ON "tag" USING btree (lower("name"));