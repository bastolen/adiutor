CREATE TABLE "task_link" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"task_id" uuid NOT NULL,
	"other_task_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_link_in_order" CHECK ("task_link"."task_id" < "task_link"."other_task_id"),
	CONSTRAINT "task_link_kind_valid" CHECK ("task_link"."kind" in ('related', 'blocks', 'blocked_by'))
);
--> statement-breakpoint
CREATE TABLE "task_request_link" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"task_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "task_entry" DROP CONSTRAINT "task_entry_relation_fits_values";--> statement-breakpoint
ALTER TABLE "task_entry" DROP CONSTRAINT "task_entry_kind_valid";--> statement-breakpoint
ALTER TABLE "task_entry" ADD COLUMN "link_kind" text;--> statement-breakpoint
ALTER TABLE "task_link" ADD CONSTRAINT "task_link_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_link" ADD CONSTRAINT "task_link_other_task_id_task_id_fk" FOREIGN KEY ("other_task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_request_link" ADD CONSTRAINT "task_request_link_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_request_link" ADD CONSTRAINT "task_request_link_request_id_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_request_link" ADD CONSTRAINT "task_request_link_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "task_link_pair_idx" ON "task_link" USING btree ("task_id","other_task_id");--> statement-breakpoint
CREATE INDEX "task_link_other_idx" ON "task_link" USING btree ("other_task_id","task_id");--> statement-breakpoint
CREATE UNIQUE INDEX "task_request_link_pair_idx" ON "task_request_link" USING btree ("task_id","request_id");--> statement-breakpoint
CREATE INDEX "task_request_link_request_idx" ON "task_request_link" USING btree ("request_id","task_id");--> statement-breakpoint
CREATE INDEX "task_request_link_created_by_idx" ON "task_request_link" USING btree ("created_by");--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_link_kind_fits" CHECK (("task_entry"."kind" = 'link') = ("task_entry"."link_kind" is not null));--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_link_kind_valid" CHECK ("task_entry"."link_kind" in ('related', 'blocks', 'blocked_by'));--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_relation_fits_values" CHECK (case when "task_entry"."kind" in ('subtasks', 'parent', 'link') then "task_entry"."to_value" in ('added', 'removed') and "task_entry"."from_value" is null else "task_entry"."other_task_id" is null end);--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_kind_valid" CHECK ("task_entry"."kind" in ('comment', 'status', 'priority', 'due', 'title', 'assignees', 'subtasks', 'parent', 'link'));