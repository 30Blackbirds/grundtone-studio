ALTER TABLE "config_version" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "config_version" ADD COLUMN "accepted_warnings" jsonb;