CREATE TABLE "task_mention" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"task_id" uuid NOT NULL,
	"entry_id" uuid,
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "task_participant" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"task_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_participant_role_valid" CHECK ("task_participant"."role" in ('assignee', 'subscriber'))
);
--> statement-breakpoint
ALTER TABLE "task_entry" DROP CONSTRAINT "task_entry_kind_valid";--> statement-breakpoint
ALTER TABLE "task_entry" ADD COLUMN "person_id" uuid;--> statement-breakpoint
ALTER TABLE "task_mention" ADD CONSTRAINT "task_mention_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_mention" ADD CONSTRAINT "task_mention_entry_id_task_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."task_entry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_mention" ADD CONSTRAINT "task_mention_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_participant" ADD CONSTRAINT "task_participant_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_participant" ADD CONSTRAINT "task_participant_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_mention_task_idx" ON "task_mention" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "task_mention_entry_idx" ON "task_mention" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX "task_mention_user_idx" ON "task_mention" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "task_participant_task_user_role_idx" ON "task_participant" USING btree ("task_id","user_id","role");--> statement-breakpoint
CREATE INDEX "task_participant_user_idx" ON "task_participant" USING btree ("user_id","role","task_id");--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_person_id_user_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_entry_person_idx" ON "task_entry" USING btree ("person_id");--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_assignment_fits_values" CHECK (case when "task_entry"."kind" = 'assignees' then "task_entry"."to_value" in ('assigned', 'unassigned') and "task_entry"."from_value" is null else "task_entry"."person_id" is null end);--> statement-breakpoint
ALTER TABLE "task_entry" ADD CONSTRAINT "task_entry_kind_valid" CHECK ("task_entry"."kind" in ('comment', 'status', 'priority', 'due', 'title', 'assignees'));