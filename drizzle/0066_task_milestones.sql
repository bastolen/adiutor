CREATE TABLE "project_label" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"project_id" uuid NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"tone" text DEFAULT 'grey' NOT NULL,
	"archived_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone,
	CONSTRAINT "project_label_key_form" CHECK ("project_label"."key" ~ '^[a-z0-9_]{1,40}$'),
	CONSTRAINT "project_label_tone_valid" CHECK ("project_label"."tone" in ('grey', 'blue', 'green', 'yellow', 'red', 'purple'))
);
--> statement-breakpoint
CREATE TABLE "project_milestone" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"due_on" date,
	"closed_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "task_label" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"task_id" uuid NOT NULL,
	"label_id" uuid NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "task_entry" DROP CONSTRAINT "task_entry_kind_fits_values";--> statement-breakpoint
ALTER TABLE "task_entry" DROP CONSTRAINT "task_entry_kind_valid";--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "milestone_id" uuid;--> statement-breakpoint
ALTER TABLE "task_entry" ADD COLUMN "milestone_id" uuid;--> statement-breakpoint
ALTER TABLE "task_entry" ADD COLUMN "from_milestone_id" uuid;--> statement-breakpoint
ALTER TABLE "task_entry" ADD COLUMN "label_id" uuid;--> statement-breakpoint
ALTER TABLE "project_label" ADD CONSTRAINT "project_label_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_label" ADD CONSTRAINT "project_label_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_milestone" ADD CONSTRAINT "project_milestone_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_milestone" ADD CONSTRAINT "project_milestone_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_label" ADD CONSTRAINT "task_label_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_label" ADD CONSTRAINT "task_label_label_id_project_label_id_fk" FOREIGN KEY ("label_id") REFERENCES "public"."project_label"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_label_key_idx" ON "project_label" USING btree ("project_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "project_label_name_idx" ON "project_label" USING btree ("project_id",lower("name"));--> statement-breakpoint
CREATE INDEX "project_label_created_by_idx" ON "project_label" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "project_milestone_project_idx" ON "project_milestone" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "project_milestone_created_by_idx" ON "project_milestone" USING btree ("created_by");--> statement-breakpoint
CREATE UNIQUE INDEX "task_label_task_label_idx" ON "task_label" USING btree ("task_id","label_id");--> statement-breakpoint
CREATE INDEX "task_label_label_idx" ON "task_label" USING btree ("label_id","task_id");--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_milestone_id_project_milestone_id_fk" FOREIGN KEY ("milestone_id") REFERENCES "public"."project_milestone"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_milestone_id_project_milestone_id_fk" FOREIGN KEY ("milestone_id") REFERENCES "public"."project_milestone"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_from_milestone_id_project_milestone_id_fk" FOREIGN KEY ("from_milestone_id") REFERENCES "public"."project_milestone"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_label_id_project_label_id_fk" FOREIGN KEY ("label_id") REFERENCES "public"."project_label"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_milestone_idx" ON "task" USING btree ("milestone_id");--> statement-breakpoint
CREATE INDEX "task_entry_milestone_idx" ON "task_entry" USING btree ("milestone_id");--> statement-breakpoint
CREATE INDEX "task_entry_from_milestone_idx" ON "task_entry" USING btree ("from_milestone_id");--> statement-breakpoint
CREATE INDEX "task_entry_label_idx" ON "task_entry" USING btree ("label_id");--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_milestone_fits_values" CHECK (case when "task_entry"."kind" = 'milestone' then "task_entry"."milestone_id" is distinct from "task_entry"."from_milestone_id" and "task_entry"."from_value" is null and "task_entry"."to_value" is null else "task_entry"."milestone_id" is null and "task_entry"."from_milestone_id" is null end);--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_label_fits_values" CHECK (case when "task_entry"."kind" = 'labels' then "task_entry"."label_id" is not null and "task_entry"."to_value" in ('added', 'removed') and "task_entry"."from_value" is null else "task_entry"."label_id" is null end);--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_kind_fits_values" CHECK (("task_entry"."kind" = 'comment') = ("task_entry"."body" is not null) and ("task_entry"."kind" <> 'comment' or ("task_entry"."from_value" is null and "task_entry"."to_value" is null)) and ("task_entry"."kind" in ('comment', 'due', 'milestone') or "task_entry"."to_value" is not null));--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_kind_valid" CHECK ("task_entry"."kind" in ('comment', 'status', 'priority', 'due', 'title', 'assignees', 'subtasks', 'parent', 'link', 'milestone', 'labels'));