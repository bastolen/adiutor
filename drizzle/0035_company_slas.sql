CREATE TABLE "company_inactive_period" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "company_inactive_period_order" CHECK ("company_inactive_period"."ended_at" is null or "company_inactive_period"."ended_at" >= "company_inactive_period"."started_at")
);
--> statement-breakpoint
CREATE TABLE "company_sla" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"company_id" uuid NOT NULL,
	"sla_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "company_inactive_period" ADD CONSTRAINT "company_inactive_period_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_sla" ADD CONSTRAINT "company_sla_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_sla" ADD CONSTRAINT "company_sla_sla_id_sla_id_fk" FOREIGN KEY ("sla_id") REFERENCES "public"."sla"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "company_inactive_period_company_idx" ON "company_inactive_period" USING btree ("company_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "company_inactive_period_open_idx" ON "company_inactive_period" USING btree ("company_id") WHERE "company_inactive_period"."ended_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "company_sla_company_idx" ON "company_sla" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "company_sla_sla_idx" ON "company_sla" USING btree ("sla_id");--> statement-breakpoint
-- Companies deactivated now get the period they're in, so their SLA times stand still from when it began.
INSERT INTO "company_inactive_period" ("company_id", "started_at") SELECT "id", "deactivated_at" FROM "company" WHERE "deactivated_at" IS NOT NULL;
