ALTER TABLE "app_session" ADD COLUMN "id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "app_session" ADD COLUMN "user_agent" text;--> statement-breakpoint
ALTER TABLE "local_link" ADD COLUMN "new_email" text;--> statement-breakpoint
CREATE UNIQUE INDEX "app_session_id_unique_idx" ON "app_session" USING btree ("id");