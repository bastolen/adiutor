CREATE TABLE "incoming_mail" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"mail_hash" text NOT NULL,
	"outcome" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "incoming_mail_outcome_valid" CHECK ("incoming_mail"."outcome" in ('added', 'refused'))
);
--> statement-breakpoint
ALTER TABLE "request_entry" ADD COLUMN "via" text;--> statement-breakpoint
CREATE UNIQUE INDEX "incoming_mail_mail_hash_idx" ON "incoming_mail" USING btree ("mail_hash");--> statement-breakpoint
CREATE INDEX "incoming_mail_created_at_idx" ON "incoming_mail" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_via_written" CHECK ("request_entry"."via" is null or "request_entry"."kind" in ('comment', 'note'));--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_via_valid" CHECK ("request_entry"."via" in ('email'));