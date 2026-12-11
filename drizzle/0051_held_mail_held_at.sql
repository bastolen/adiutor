ALTER TABLE "held_mail" ADD COLUMN "held_at" timestamp with time zone;--> statement-breakpoint
-- Held mails kept before this were held whole, in one transaction.
UPDATE "held_mail" SET "held_at" = "created_at";
