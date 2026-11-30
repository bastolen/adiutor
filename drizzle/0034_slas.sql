CREATE TABLE "sla" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "sla_closed_day" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"day" date NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sla_target" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"sla_id" uuid NOT NULL,
	"request_type_key" text NOT NULL,
	"counting" text NOT NULL,
	"response_minutes" integer,
	"resolution_minutes" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sla_target_counting_valid" CHECK ("sla_target"."counting" in ('all_days', 'working_days', 'business_hours')),
	CONSTRAINT "sla_target_response_minutes_range" CHECK ("sla_target"."response_minutes" is null or "sla_target"."response_minutes" between 1 and 59999),
	CONSTRAINT "sla_target_resolution_minutes_range" CHECK ("sla_target"."resolution_minutes" is null or "sla_target"."resolution_minutes" between 1 and 59999),
	CONSTRAINT "sla_target_has_a_time" CHECK ("sla_target"."response_minutes" is not null or "sla_target"."resolution_minutes" is not null)
);
--> statement-breakpoint
ALTER TABLE "sla_target" ADD CONSTRAINT "sla_target_sla_id_sla_id_fk" FOREIGN KEY ("sla_id") REFERENCES "public"."sla"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sla_target" ADD CONSTRAINT "sla_target_request_type_key_request_type_key_fk" FOREIGN KEY ("request_type_key") REFERENCES "public"."request_type"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sla_name_idx" ON "sla" USING btree (lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "sla_closed_day_day_idx" ON "sla_closed_day" USING btree ("day");--> statement-breakpoint
CREATE UNIQUE INDEX "sla_target_sla_type_idx" ON "sla_target" USING btree ("sla_id","request_type_key");--> statement-breakpoint
CREATE INDEX "sla_target_type_idx" ON "sla_target" USING btree ("request_type_key");