CREATE TABLE "incoming_mail_attempt" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"mail_key" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_attempt_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "incoming_mail_attempt_mail_key_idx" ON "incoming_mail_attempt" USING btree ("mail_key");--> statement-breakpoint
CREATE INDEX "incoming_mail_attempt_last_attempt_at_idx" ON "incoming_mail_attempt" USING btree ("last_attempt_at");