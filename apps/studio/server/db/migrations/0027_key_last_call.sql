ALTER TABLE "api_key" ADD COLUMN "last_domain" text;--> statement-breakpoint
ALTER TABLE "api_key" ADD COLUMN "last_refused" boolean DEFAULT false NOT NULL;