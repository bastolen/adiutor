CREATE TABLE "planned_deletion" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"project_id" uuid NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"planned_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "retired_project_key" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "retired_project_key_form" CHECK ("retired_project_key"."key" ~ '^[A-Z][A-Z0-9]{1,9}$')
);
--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "deletion_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "planned_deletion" ADD CONSTRAINT "planned_deletion_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_deletion" ADD CONSTRAINT "planned_deletion_planned_by_user_id_fk" FOREIGN KEY ("planned_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "planned_deletion_project_idx" ON "planned_deletion" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "planned_deletion_planned_by_idx" ON "planned_deletion" USING btree ("planned_by");--> statement-breakpoint
CREATE INDEX "planned_deletion_due_at_idx" ON "planned_deletion" USING btree ("due_at");--> statement-breakpoint
CREATE UNIQUE INDEX "retired_project_key_key_idx" ON "retired_project_key" USING btree ("key");--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_deletion_started_fits" CHECK ("project"."deletion_started_at" is null or "project"."archived_at" is not null);