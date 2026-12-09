CREATE TABLE "hours_bundle" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"minutes" integer NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date,
	"reference" text,
	"note" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	CONSTRAINT "hours_bundle_minutes_range" CHECK ("hours_bundle"."minutes" between 1 and 599940),
	CONSTRAINT "hours_bundle_starts_range" CHECK ("hours_bundle"."starts_on" between '2000-01-01' and '2099-12-31'),
	CONSTRAINT "hours_bundle_ends_range" CHECK ("hours_bundle"."ends_on" is null or "hours_bundle"."ends_on" between "hours_bundle"."starts_on" and '2099-12-31'),
	CONSTRAINT "hours_bundle_reference_length" CHECK (char_length("hours_bundle"."reference") between 1 and 100),
	CONSTRAINT "hours_bundle_note_length" CHECK (char_length("hours_bundle"."note") between 1 and 300),
	CONSTRAINT "hours_bundle_version_range" CHECK ("hours_bundle"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "hours_bundle_version" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"bundle_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"change" text NOT NULL,
	"minutes" integer NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date,
	"reference" text,
	"note" text,
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hours_bundle_version_minutes_range" CHECK ("hours_bundle_version"."minutes" between 1 and 599940),
	CONSTRAINT "hours_bundle_version_starts_range" CHECK ("hours_bundle_version"."starts_on" between '2000-01-01' and '2099-12-31'),
	CONSTRAINT "hours_bundle_version_ends_range" CHECK ("hours_bundle_version"."ends_on" is null or "hours_bundle_version"."ends_on" between "hours_bundle_version"."starts_on" and '2099-12-31'),
	CONSTRAINT "hours_bundle_version_reference_length" CHECK (char_length("hours_bundle_version"."reference") between 1 and 100),
	CONSTRAINT "hours_bundle_version_note_length" CHECK (char_length("hours_bundle_version"."note") between 1 and 300),
	CONSTRAINT "hours_bundle_version_version_range" CHECK ("hours_bundle_version"."version" >= 1),
	CONSTRAINT "hours_bundle_version_change_known" CHECK ("hours_bundle_version"."change" in ('added', 'changed', 'removed'))
);
--> statement-breakpoint
ALTER TABLE "hours_bundle" ADD CONSTRAINT "hours_bundle_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hours_bundle_version" ADD CONSTRAINT "hours_bundle_version_bundle_id_hours_bundle_id_fk" FOREIGN KEY ("bundle_id") REFERENCES "public"."hours_bundle"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hours_bundle_version" ADD CONSTRAINT "hours_bundle_version_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hours_bundle_company_idx" ON "hours_bundle" USING btree ("company_id","starts_on","id");--> statement-breakpoint
CREATE UNIQUE INDEX "hours_bundle_version_bundle_idx" ON "hours_bundle_version" USING btree ("bundle_id","version");--> statement-breakpoint
CREATE INDEX "hours_bundle_version_user_idx" ON "hours_bundle_version" USING btree ("user_id");