CREATE TABLE "brand_cleanup" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"key_prefixes" jsonb NOT NULL,
	"links" jsonb NOT NULL,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
