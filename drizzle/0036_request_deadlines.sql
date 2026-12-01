CREATE TABLE "request_deadline" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"request_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"company_id" uuid NOT NULL,
	"sla_id" uuid NOT NULL,
	"type_key" text NOT NULL,
	"counting" text NOT NULL,
	"target_minutes" integer NOT NULL,
	"applies_from" timestamp with time zone NOT NULL,
	"state" text NOT NULL,
	"due_at" timestamp with time zone,
	"soon_at" timestamp with time zone,
	"remaining_seconds" integer,
	"passed_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"missed_noted_at" timestamp with time zone,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "request_deadline_kind_valid" CHECK ("request_deadline"."kind" in ('response', 'resolution')),
	CONSTRAINT "request_deadline_counting_valid" CHECK ("request_deadline"."counting" in ('all_days', 'working_days', 'business_hours')),
	CONSTRAINT "request_deadline_state_valid" CHECK ("request_deadline"."state" in ('running', 'paused', 'met', 'missed', 'ended')),
	CONSTRAINT "request_deadline_target_range" CHECK ("request_deadline"."target_minutes" between 1 and 59999)
);
--> statement-breakpoint
ALTER TABLE "request_deadline" ADD CONSTRAINT "request_deadline_request_id_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_deadline" ADD CONSTRAINT "request_deadline_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_deadline" ADD CONSTRAINT "request_deadline_sla_id_sla_id_fk" FOREIGN KEY ("sla_id") REFERENCES "public"."sla"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_deadline" ADD CONSTRAINT "request_deadline_type_key_request_type_key_fk" FOREIGN KEY ("type_key") REFERENCES "public"."request_type"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "request_deadline_request_kind_idx" ON "request_deadline" USING btree ("request_id","kind");--> statement-breakpoint
CREATE INDEX "request_deadline_company_idx" ON "request_deadline" USING btree ("company_id","decided_at");--> statement-breakpoint
CREATE INDEX "request_deadline_sla_idx" ON "request_deadline" USING btree ("sla_id");--> statement-breakpoint
CREATE INDEX "request_deadline_type_idx" ON "request_deadline" USING btree ("type_key");--> statement-breakpoint
CREATE INDEX "request_deadline_due_idx" ON "request_deadline" USING btree ("due_at") WHERE "request_deadline"."state" = 'running';--> statement-breakpoint
CREATE INDEX "request_deadline_unnoted_idx" ON "request_deadline" USING btree ("passed_at") WHERE "request_deadline"."missed_noted_at" is null and "request_deadline"."passed_at" is not null;