CREATE TABLE "task" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"project_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"description_format" text DEFAULT 'markdown' NOT NULL,
	"description_edited_at" timestamp with time zone,
	"status" text DEFAULT 'todo' NOT NULL,
	"priority" text DEFAULT 'normal' NOT NULL,
	"due_on" date,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_status_valid" CHECK ("task"."status" in ('todo', 'in_progress', 'in_review', 'done', 'cancelled')),
	CONSTRAINT "task_priority_valid" CHECK ("task"."priority" in ('low', 'normal', 'high')),
	CONSTRAINT "task_description_format_valid" CHECK ("task"."description_format" in ('plain', 'markdown')),
	CONSTRAINT "task_number_positive" CHECK ("task"."number" > 0)
);
--> statement-breakpoint
CREATE TABLE "task_entry" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"task_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"author_id" uuid,
	"body" text,
	"body_format" text DEFAULT 'markdown' NOT NULL,
	"edited_at" timestamp with time zone,
	"from_value" text,
	"to_value" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_entry_kind_fits_values" CHECK (("task_entry"."kind" = 'comment') = ("task_entry"."body" is not null) and ("task_entry"."kind" <> 'comment' or ("task_entry"."from_value" is null and "task_entry"."to_value" is null)) and ("task_entry"."kind" in ('comment', 'due') or "task_entry"."to_value" is not null)),
	CONSTRAINT "task_entry_kind_valid" CHECK ("task_entry"."kind" in ('comment', 'status', 'priority', 'due', 'title')),
	CONSTRAINT "task_entry_body_format_valid" CHECK ("task_entry"."body_format" in ('plain', 'markdown'))
);
--> statement-breakpoint
CREATE TABLE "task_text_version" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"task_id" uuid NOT NULL,
	"entry_id" uuid,
	"body" text NOT NULL,
	"body_format" text NOT NULL,
	"edited_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_text_version_body_format_valid" CHECK ("task_text_version"."body_format" in ('plain', 'markdown'))
);
--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "last_number" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_text_version" ADD CONSTRAINT "task_text_version_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_text_version" ADD CONSTRAINT "task_text_version_entry_id_task_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."task_entry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_text_version" ADD CONSTRAINT "task_text_version_edited_by_user_id_fk" FOREIGN KEY ("edited_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "task_project_number_idx" ON "task" USING btree ("project_id","number");--> statement-breakpoint
CREATE INDEX "task_project_activity_idx" ON "task" USING btree ("project_id","last_activity_at","id");--> statement-breakpoint
CREATE INDEX "task_created_by_idx" ON "task" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "task_title_search_idx" ON "task" USING gin (to_tsvector('simple', regexp_replace(normalize(regexp_replace("title", '\[@\]\(mention:[0-9a-f-]+\)', ' ', 'g'), NFD), '[\u0300-\u036f]', '', 'g')));--> statement-breakpoint
CREATE INDEX "task_description_search_idx" ON "task" USING gin (to_tsvector('simple', regexp_replace(normalize(regexp_replace("description", '\[@\]\(mention:[0-9a-f-]+\)', ' ', 'g'), NFD), '[\u0300-\u036f]', '', 'g')));--> statement-breakpoint
CREATE INDEX "task_entry_task_idx" ON "task_entry" USING btree ("task_id","id");--> statement-breakpoint
CREATE INDEX "task_entry_author_idx" ON "task_entry" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "task_entry_body_search_idx" ON "task_entry" USING gin (to_tsvector('simple', regexp_replace(normalize(regexp_replace("body", '\[@\]\(mention:[0-9a-f-]+\)', ' ', 'g'), NFD), '[\u0300-\u036f]', '', 'g'))) WHERE "task_entry"."kind" = 'comment';--> statement-breakpoint
CREATE INDEX "task_text_version_task_idx" ON "task_text_version" USING btree ("task_id","id");--> statement-breakpoint
CREATE INDEX "task_text_version_entry_idx" ON "task_text_version" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX "task_text_version_edited_by_idx" ON "task_text_version" USING btree ("edited_by");--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_last_number_counted" CHECK ("project"."last_number" >= 0);