CREATE TABLE "request_time" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"request_id" uuid NOT NULL,
	"user_id" uuid,
	"worked_on" date NOT NULL,
	"minutes" integer NOT NULL,
	"rounding" integer NOT NULL,
	"rounded_minutes" integer NOT NULL,
	"counts" boolean NOT NULL,
	"shown" boolean DEFAULT false NOT NULL,
	"description" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	CONSTRAINT "request_time_minutes_range" CHECK ("request_time"."minutes" between 1 and 1440),
	CONSTRAINT "request_time_rounding_known" CHECK ("request_time"."rounding" in (1, 5, 10, 15, 30)),
	CONSTRAINT "request_time_rounded_fits" CHECK ("request_time"."rounded_minutes" = (("request_time"."minutes" + "request_time"."rounding" - 1) / "request_time"."rounding") * "request_time"."rounding"),
	CONSTRAINT "request_time_shown_fits" CHECK (not ("request_time"."counts" and "request_time"."shown")),
	CONSTRAINT "request_time_version_range" CHECK ("request_time"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "request_time_version" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"time_id" uuid NOT NULL,
	"entry_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"user_id" uuid,
	"worked_on" date NOT NULL,
	"minutes" integer NOT NULL,
	"rounding" integer NOT NULL,
	"rounded_minutes" integer NOT NULL,
	"counts" boolean NOT NULL,
	"shown" boolean DEFAULT false NOT NULL,
	"description" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "request_time_version_minutes_range" CHECK ("request_time_version"."minutes" between 1 and 1440),
	CONSTRAINT "request_time_version_rounding_known" CHECK ("request_time_version"."rounding" in (1, 5, 10, 15, 30)),
	CONSTRAINT "request_time_version_rounded_fits" CHECK ("request_time_version"."rounded_minutes" = (("request_time_version"."minutes" + "request_time_version"."rounding" - 1) / "request_time_version"."rounding") * "request_time_version"."rounding"),
	CONSTRAINT "request_time_version_shown_fits" CHECK (not ("request_time_version"."counts" and "request_time_version"."shown")),
	CONSTRAINT "request_time_version_version_range" CHECK ("request_time_version"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "request_entry" DROP CONSTRAINT "request_entry_kind_valid";--> statement-breakpoint
ALTER TABLE "request_type" ADD COLUMN "time_counts" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "request_time" ADD CONSTRAINT "request_time_request_id_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_time" ADD CONSTRAINT "request_time_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_time_version" ADD CONSTRAINT "request_time_version_time_id_request_time_id_fk" FOREIGN KEY ("time_id") REFERENCES "public"."request_time"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_time_version" ADD CONSTRAINT "request_time_version_entry_id_request_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."request_entry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_time_version" ADD CONSTRAINT "request_time_version_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "request_time_request_idx" ON "request_time" USING btree ("request_id","worked_on","id");--> statement-breakpoint
CREATE INDEX "request_time_user_idx" ON "request_time" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "request_time_worked_on_idx" ON "request_time" USING btree ("worked_on") WHERE "request_time"."removed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "request_time_version_time_idx" ON "request_time_version" USING btree ("time_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "request_time_version_entry_idx" ON "request_time_version" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX "request_time_version_user_idx" ON "request_time_version" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_time_fits_values" CHECK ("request_entry"."kind" <> 'time' or ("request_entry"."to_value" in ('logged', 'changed', 'removed') and "request_entry"."from_value" is null and "request_entry"."author_side" = 'staff'));--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_kind_valid" CHECK ("request_entry"."kind" in ('comment', 'note', 'status', 'title', 'type', 'priority', 'assignee', 'deadline', 'time'));