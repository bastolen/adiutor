CREATE TABLE "oauth_app" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"scopes" text[] NOT NULL,
	"redirect_uris" text[] NOT NULL,
	"secret_hash" text,
	"secret_start" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"removed_at" timestamp with time zone,
	"removed_by" uuid,
	CONSTRAINT "oauth_app_kind_valid" CHECK ("oauth_app"."kind" in ('confidential', 'public')),
	CONSTRAINT "oauth_app_scopes_valid" CHECK (cardinality("oauth_app"."scopes") > 0 and "oauth_app"."scopes" <@ array['read', 'write']::text[]),
	CONSTRAINT "oauth_app_redirect_uris_count" CHECK (cardinality("oauth_app"."redirect_uris") between 1 and 10),
	CONSTRAINT "oauth_app_secret_kind" CHECK (("oauth_app"."kind" = 'confidential') = ("oauth_app"."secret_hash" is not null and "oauth_app"."secret_start" is not null))
);
--> statement-breakpoint
CREATE TABLE "oauth_code" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"grant_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"redirect_uri" text NOT NULL,
	"code_challenge" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "oauth_grant" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"app_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"scopes" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	"mfa_verified" boolean DEFAULT false NOT NULL,
	"mfa_method" text,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	CONSTRAINT "oauth_grant_scopes_valid" CHECK (cardinality("oauth_grant"."scopes") > 0 and "oauth_grant"."scopes" <@ array['read', 'write']::text[])
);
--> statement-breakpoint
CREATE TABLE "oauth_refresh_token" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"grant_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "api_idempotency" ADD COLUMN "grant_id" uuid;--> statement-breakpoint
ALTER TABLE "api_token" ADD COLUMN "grant_id" uuid;--> statement-breakpoint
ALTER TABLE "oauth_app" ADD CONSTRAINT "oauth_app_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_app" ADD CONSTRAINT "oauth_app_removed_by_user_id_fk" FOREIGN KEY ("removed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_code" ADD CONSTRAINT "oauth_code_grant_id_oauth_grant_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."oauth_grant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_grant" ADD CONSTRAINT "oauth_grant_app_id_oauth_app_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."oauth_app"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_grant" ADD CONSTRAINT "oauth_grant_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_grant" ADD CONSTRAINT "oauth_grant_revoked_by_user_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_refresh_token" ADD CONSTRAINT "oauth_refresh_token_grant_id_oauth_grant_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."oauth_grant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "oauth_app_secret_idx" ON "oauth_app" USING btree ("secret_hash");--> statement-breakpoint
CREATE INDEX "oauth_app_created_by_idx" ON "oauth_app" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "oauth_app_removed_by_idx" ON "oauth_app" USING btree ("removed_by");--> statement-breakpoint
CREATE UNIQUE INDEX "oauth_code_hash_idx" ON "oauth_code" USING btree ("code_hash");--> statement-breakpoint
CREATE INDEX "oauth_code_grant_idx" ON "oauth_code" USING btree ("grant_id");--> statement-breakpoint
CREATE INDEX "oauth_code_expires_idx" ON "oauth_code" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "oauth_grant_user_idx" ON "oauth_grant" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "oauth_grant_app_idx" ON "oauth_grant" USING btree ("app_id","created_at");--> statement-breakpoint
CREATE INDEX "oauth_grant_revoked_by_idx" ON "oauth_grant" USING btree ("revoked_by");--> statement-breakpoint
CREATE UNIQUE INDEX "oauth_refresh_token_hash_idx" ON "oauth_refresh_token" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "oauth_refresh_token_grant_idx" ON "oauth_refresh_token" USING btree ("grant_id");--> statement-breakpoint
CREATE INDEX "oauth_refresh_token_expires_idx" ON "oauth_refresh_token" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "api_idempotency" ADD CONSTRAINT "api_idempotency_grant_id_oauth_grant_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."oauth_grant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_token" ADD CONSTRAINT "api_token_grant_id_oauth_grant_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."oauth_grant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "api_idempotency_grant_key_idx" ON "api_idempotency" USING btree ("grant_id","key");--> statement-breakpoint
CREATE INDEX "api_token_grant_idx" ON "api_token" USING btree ("grant_id");