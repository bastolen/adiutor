CREATE TABLE "incoming_mail" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"mail_hash" text NOT NULL,
	"outcome" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "incoming_mail_outcome_valid" CHECK ("incoming_mail"."outcome" in ('added', 'refused'))
);
--> statement-breakpoint
CREATE TABLE "incoming_mail_attempt" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"mail_key" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_attempt_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "request_reply_address" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"as_note" boolean NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "request_entry" ADD COLUMN "via" text;--> statement-breakpoint
ALTER TABLE "request_reply_address" ADD CONSTRAINT "request_reply_address_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_reply_address" ADD CONSTRAINT "request_reply_address_request_id_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "incoming_mail_mail_hash_idx" ON "incoming_mail" USING btree ("mail_hash");--> statement-breakpoint
CREATE INDEX "incoming_mail_created_at_idx" ON "incoming_mail" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "incoming_mail_attempt_mail_key_idx" ON "incoming_mail_attempt" USING btree ("mail_key");--> statement-breakpoint
CREATE INDEX "incoming_mail_attempt_last_attempt_at_idx" ON "incoming_mail_attempt" USING btree ("last_attempt_at");--> statement-breakpoint
CREATE UNIQUE INDEX "request_reply_address_token_hash_idx" ON "request_reply_address" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "request_reply_address_user_idx" ON "request_reply_address" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "request_reply_address_request_idx" ON "request_reply_address" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "request_reply_address_expires_at_idx" ON "request_reply_address" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_via_written" CHECK ("request_entry"."via" is null or "request_entry"."kind" in ('comment', 'note'));--> statement-breakpoint
ALTER TABLE "request_entry" ADD CONSTRAINT "request_entry_via_valid" CHECK ("request_entry"."via" in ('email'));