CREATE TABLE "company_copy" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"requested_by" uuid,
	"state" text DEFAULT 'making' NOT NULL,
	"locale" text DEFAULT 'en-US' NOT NULL,
	"stage" text DEFAULT 'requests' NOT NULL,
	"cursor" integer DEFAULT 0 NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	"parts" integer DEFAULT 1 NOT NULL,
	"part_size" bigint DEFAULT 0 NOT NULL,
	"size" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	CONSTRAINT "company_copy_state_valid" CHECK ("company_copy"."state" in ('making', 'ready', 'failed')),
	CONSTRAINT "company_copy_locale_valid" CHECK ("company_copy"."locale" in ('en-US', 'nl-NL', 'es-ES')),
	CONSTRAINT "company_copy_stage_valid" CHECK ("company_copy"."stage" in ('requests', 'people', 'hours', 'about')),
	CONSTRAINT "company_copy_finished_fits" CHECK (("company_copy"."state" = 'making') = ("company_copy"."finished_at" is null) and ("company_copy"."finished_at" is null) = ("company_copy"."ends_at" is null))
);
--> statement-breakpoint
CREATE TABLE "company_copy_entry" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"copy_id" uuid NOT NULL,
	"part" integer NOT NULL,
	"path" text NOT NULL,
	"content" text,
	"attachment_id" uuid,
	CONSTRAINT "company_copy_entry_one_source" CHECK (("company_copy_entry"."content" is null) <> ("company_copy_entry"."attachment_id" is null))
);
--> statement-breakpoint
ALTER TABLE "company_copy" ADD CONSTRAINT "company_copy_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_copy" ADD CONSTRAINT "company_copy_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_copy_entry" ADD CONSTRAINT "company_copy_entry_copy_id_company_copy_id_fk" FOREIGN KEY ("copy_id") REFERENCES "public"."company_copy"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_copy_entry" ADD CONSTRAINT "company_copy_entry_attachment_id_request_attachment_id_fk" FOREIGN KEY ("attachment_id") REFERENCES "public"."request_attachment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "company_copy_company_idx" ON "company_copy" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "company_copy_requested_by_idx" ON "company_copy" USING btree ("requested_by");--> statement-breakpoint
CREATE INDEX "company_copy_ends_at_idx" ON "company_copy" USING btree ("ends_at");--> statement-breakpoint
CREATE UNIQUE INDEX "company_copy_making_idx" ON "company_copy" USING btree ("company_id") WHERE "company_copy"."state" = 'making';--> statement-breakpoint
CREATE INDEX "company_copy_entry_copy_idx" ON "company_copy_entry" USING btree ("copy_id","part","id");--> statement-breakpoint
CREATE INDEX "company_copy_entry_attachment_idx" ON "company_copy_entry" USING btree ("attachment_id");