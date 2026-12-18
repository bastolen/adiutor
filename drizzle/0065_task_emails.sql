CREATE TABLE "task_reminder" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"task_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"due_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_reminder_kind_valid" CHECK ("task_reminder"."kind" in ('due_soon', 'overdue'))
);
--> statement-breakpoint
ALTER TABLE "request_sign_in_link" ALTER COLUMN "request_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "task_emails" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "request_sign_in_link" ADD COLUMN "task_id" uuid;--> statement-breakpoint
ALTER TABLE "task_reminder" ADD CONSTRAINT "task_reminder_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_reminder" ADD CONSTRAINT "task_reminder_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "task_reminder_once_idx" ON "task_reminder" USING btree ("task_id","user_id","kind","due_on");--> statement-breakpoint
CREATE INDEX "task_reminder_user_idx" ON "task_reminder" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "request_sign_in_link" ADD CONSTRAINT "request_sign_in_link_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "request_sign_in_link_task_idx" ON "request_sign_in_link" USING btree ("task_id");--> statement-breakpoint
ALTER TABLE "request_sign_in_link" ADD CONSTRAINT "request_sign_in_link_one_target" CHECK (("request_sign_in_link"."request_id" is null) <> ("request_sign_in_link"."task_id" is null));