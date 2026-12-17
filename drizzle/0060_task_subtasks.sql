CREATE TABLE "task_checklist_item" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"task_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"text" text NOT NULL,
	"checked_at" timestamp with time zone,
	"checked_by" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_checklist_item_checked_by_ticked" CHECK ("task_checklist_item"."checked_by" is null or "task_checklist_item"."checked_at" is not null)
);
--> statement-breakpoint
ALTER TABLE "task_entry" DROP CONSTRAINT "task_entry_kind_valid";--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "task_entry" ADD COLUMN "other_task_id" uuid;--> statement-breakpoint
ALTER TABLE "task_checklist_item" ADD CONSTRAINT "task_checklist_item_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_checklist_item" ADD CONSTRAINT "task_checklist_item_checked_by_user_id_fk" FOREIGN KEY ("checked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_checklist_item" ADD CONSTRAINT "task_checklist_item_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "task_checklist_item_task_position_idx" ON "task_checklist_item" USING btree ("task_id","position");--> statement-breakpoint
CREATE INDEX "task_checklist_item_checked_by_idx" ON "task_checklist_item" USING btree ("checked_by");--> statement-breakpoint
CREATE INDEX "task_checklist_item_created_by_idx" ON "task_checklist_item" USING btree ("created_by");--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_parent_id_task_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."task"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_other_task_id_task_id_fk" FOREIGN KEY ("other_task_id") REFERENCES "public"."task"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_parent_idx" ON "task" USING btree ("parent_id","number");--> statement-breakpoint
CREATE INDEX "task_entry_other_task_idx" ON "task_entry" USING btree ("other_task_id");--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_not_own_parent" CHECK ("task"."parent_id" <> "task"."id");--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_relation_fits_values" CHECK (case when "task_entry"."kind" in ('subtasks', 'parent') then "task_entry"."to_value" in ('added', 'removed') and "task_entry"."from_value" is null else "task_entry"."other_task_id" is null end);--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_kind_valid" CHECK ("task_entry"."kind" in ('comment', 'status', 'priority', 'due', 'title', 'assignees', 'subtasks', 'parent'));