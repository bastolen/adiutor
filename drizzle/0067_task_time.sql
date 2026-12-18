CREATE TABLE "task_time" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"task_id" uuid NOT NULL,
	"user_id" uuid,
	"worked_on" date NOT NULL,
	"minutes" integer NOT NULL,
	"description" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	CONSTRAINT "task_time_minutes_range" CHECK ("task_time"."minutes" between 1 and 1440),
	CONSTRAINT "task_time_worked_on_range" CHECK ("task_time"."worked_on" >= '2000-01-01'),
	CONSTRAINT "task_time_version_range" CHECK ("task_time"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "task_time_version" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"time_id" uuid NOT NULL,
	"entry_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"user_id" uuid,
	"worked_on" date NOT NULL,
	"minutes" integer NOT NULL,
	"description" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_time_version_minutes_range" CHECK ("task_time_version"."minutes" between 1 and 1440),
	CONSTRAINT "task_time_version_worked_on_range" CHECK ("task_time_version"."worked_on" >= '2000-01-01'),
	CONSTRAINT "task_time_version_version_range" CHECK ("task_time_version"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "task_entry" DROP CONSTRAINT "task_entry_kind_fits_values";--> statement-breakpoint
ALTER TABLE "task_entry" DROP CONSTRAINT "task_entry_kind_valid";--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "estimate_minutes" integer;--> statement-breakpoint
ALTER TABLE "task_time" ADD CONSTRAINT "task_time_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_time" ADD CONSTRAINT "task_time_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_time_version" ADD CONSTRAINT "task_time_version_time_id_task_time_id_fk" FOREIGN KEY ("time_id") REFERENCES "public"."task_time"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_time_version" ADD CONSTRAINT "task_time_version_entry_id_task_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."task_entry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_time_version" ADD CONSTRAINT "task_time_version_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_time_task_idx" ON "task_time" USING btree ("task_id","worked_on","id");--> statement-breakpoint
CREATE INDEX "task_time_user_idx" ON "task_time" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "task_time_version_time_idx" ON "task_time_version" USING btree ("time_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "task_time_version_entry_idx" ON "task_time_version" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX "task_time_version_user_idx" ON "task_time_version" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_estimate_range" CHECK ("task"."estimate_minutes" between 1 and 59940);--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_time_fits_values" CHECK ("task_entry"."kind" <> 'time' or ("task_entry"."to_value" in ('logged', 'changed', 'removed') and "task_entry"."from_value" is null));--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_kind_fits_values" CHECK (("task_entry"."kind" = 'comment') = ("task_entry"."body" is not null) and ("task_entry"."kind" <> 'comment' or ("task_entry"."from_value" is null and "task_entry"."to_value" is null)) and ("task_entry"."kind" in ('comment', 'due', 'estimate', 'milestone') or "task_entry"."to_value" is not null));--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_kind_valid" CHECK ("task_entry"."kind" in ('comment', 'status', 'priority', 'due', 'title', 'assignees', 'subtasks', 'parent', 'link', 'milestone', 'labels', 'time', 'estimate'));