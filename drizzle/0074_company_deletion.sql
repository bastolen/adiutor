ALTER TABLE "planned_deletion" ALTER COLUMN "project_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "deletion_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "planned_deletion" ADD COLUMN "company_id" uuid;--> statement-breakpoint
ALTER TABLE "planned_deletion" ADD COLUMN "delete_accounts" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_event" ADD COLUMN "company_name" text;--> statement-breakpoint
ALTER TABLE "planned_deletion" ADD CONSTRAINT "planned_deletion_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "planned_deletion_company_idx" ON "planned_deletion" USING btree ("company_id");--> statement-breakpoint
ALTER TABLE "planned_deletion" ADD CONSTRAINT "planned_deletion_one_target" CHECK (("planned_deletion"."project_id" is null) <> ("planned_deletion"."company_id" is null));--> statement-breakpoint
ALTER TABLE "planned_deletion" ADD CONSTRAINT "planned_deletion_accounts_of_company" CHECK (not "planned_deletion"."delete_accounts" or "planned_deletion"."company_id" is not null);