ALTER TABLE "api_key" ADD COLUMN "app_kind" text DEFAULT 'website';--> statement-breakpoint
UPDATE "api_key" SET "app_kind" = NULL WHERE "key_type" <> 'publishable';