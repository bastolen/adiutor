CREATE TABLE "saved_reply" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"owner_user_id" uuid,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"body_format" text DEFAULT 'markdown' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone,
	CONSTRAINT "saved_reply_body_format_valid" CHECK ("saved_reply"."body_format" in ('plain', 'markdown'))
);
--> statement-breakpoint
ALTER TABLE "saved_reply" ADD CONSTRAINT "saved_reply_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "saved_reply_owner_title_idx" ON "saved_reply" USING btree ("owner_user_id","title");--> statement-breakpoint
CREATE INDEX "saved_reply_shared_title_idx" ON "saved_reply" USING btree ("title") WHERE "saved_reply"."owner_user_id" is null;