ALTER TABLE "request_attachment" DROP CONSTRAINT "request_attachment_sent_fits";--> statement-breakpoint
DROP INDEX "request_attachment_unsent_idx";--> statement-breakpoint
DROP INDEX "request_attachment_undrawn_idx";--> statement-breakpoint
ALTER TABLE "request_attachment" ADD COLUMN "task_id" uuid;--> statement-breakpoint
ALTER TABLE "request_attachment" ADD COLUMN "task_entry_id" uuid;--> statement-breakpoint
ALTER TABLE "request_attachment" ADD CONSTRAINT "request_attachment_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_attachment" ADD CONSTRAINT "request_attachment_task_entry_id_task_entry_id_fk" FOREIGN KEY ("task_entry_id") REFERENCES "public"."task_entry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "request_attachment_task_idx" ON "request_attachment" USING btree ("task_id","task_entry_id");--> statement-breakpoint
CREATE INDEX "request_attachment_task_entry_idx" ON "request_attachment" USING btree ("task_entry_id");--> statement-breakpoint
CREATE INDEX "request_attachment_unsent_idx" ON "request_attachment" USING btree ("created_at") WHERE "request_attachment"."request_id" is null and "request_attachment"."task_id" is null;--> statement-breakpoint
CREATE INDEX "request_attachment_undrawn_idx" ON "request_attachment" USING btree ("created_at") WHERE "request_attachment"."preview" is null and ("request_attachment"."request_id" is not null or "request_attachment"."task_id" is not null) and "request_attachment"."removed_at" is null;--> statement-breakpoint
ALTER TABLE "request_attachment" ADD CONSTRAINT "request_attachment_one_parent" CHECK ("request_attachment"."request_id" is null or "request_attachment"."task_id" is null);--> statement-breakpoint
ALTER TABLE "request_attachment" ADD CONSTRAINT "request_attachment_task_entry_fits" CHECK ("request_attachment"."task_entry_id" is null or "request_attachment"."task_id" is not null);--> statement-breakpoint
ALTER TABLE "request_attachment" ADD CONSTRAINT "request_attachment_sent_fits" CHECK ((("request_attachment"."request_id" is null and "request_attachment"."task_id" is null) or "request_attachment"."uploaded_at" is not null) and ("request_attachment"."removed_at" is null or "request_attachment"."request_id" is not null or "request_attachment"."task_id" is not null));