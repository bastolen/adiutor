CREATE TABLE "held_mail" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"request_id" uuid,
	"title" text,
	"body" text,
	"problem" text,
	"left_out" jsonb,
	"token_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"held_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"raised_request_id" uuid,
	CONSTRAINT "held_mail_kind_valid" CHECK ("held_mail"."kind" in ('request', 'reply')),
	CONSTRAINT "held_mail_problem_valid" CHECK ("held_mail"."problem" in ('tooBig', 'empty', 'tooLong', 'holdsEmail')),
	CONSTRAINT "held_mail_request_fits" CHECK (("held_mail"."kind" = 'reply') = ("held_mail"."request_id" is not null)),
	CONSTRAINT "held_mail_body_fits" CHECK (("held_mail"."title" is null and "held_mail"."body" is null) or ("held_mail"."title" is not null and ("held_mail"."body" is null) = ("held_mail"."problem" is not null)))
);
--> statement-breakpoint
CREATE TABLE "held_mail_file" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"held_mail_id" uuid,
	"name" text NOT NULL,
	"size" integer NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "incoming_mail" DROP CONSTRAINT "incoming_mail_outcome_valid";--> statement-breakpoint
ALTER TABLE "request" ADD COLUMN "via" text;--> statement-breakpoint
ALTER TABLE "held_mail" ADD CONSTRAINT "held_mail_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "held_mail" ADD CONSTRAINT "held_mail_request_id_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "held_mail" ADD CONSTRAINT "held_mail_raised_request_id_request_id_fk" FOREIGN KEY ("raised_request_id") REFERENCES "public"."request"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "held_mail_file" ADD CONSTRAINT "held_mail_file_held_mail_id_held_mail_id_fk" FOREIGN KEY ("held_mail_id") REFERENCES "public"."held_mail"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "held_mail_token_hash_idx" ON "held_mail" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "held_mail_user_idx" ON "held_mail" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "held_mail_request_idx" ON "held_mail" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "held_mail_raised_request_idx" ON "held_mail" USING btree ("raised_request_id");--> statement-breakpoint
CREATE INDEX "held_mail_expires_at_idx" ON "held_mail" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "held_mail_file_held_mail_idx" ON "held_mail_file" USING btree ("held_mail_id");--> statement-breakpoint
ALTER TABLE "incoming_mail" ADD CONSTRAINT "incoming_mail_outcome_valid" CHECK ("incoming_mail"."outcome" in ('added', 'refused', 'held'));--> statement-breakpoint
ALTER TABLE "request" ADD CONSTRAINT "request_via_valid" CHECK ("request"."via" in ('email'));