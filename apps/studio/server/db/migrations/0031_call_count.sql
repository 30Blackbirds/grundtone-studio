CREATE TABLE "call_count" (
	"key_id" uuid NOT NULL,
	"day" date NOT NULL,
	"kind" text NOT NULL,
	"source" text NOT NULL,
	"calls" bigint NOT NULL,
	"refused" bigint NOT NULL,
	"bytes" bigint NOT NULL,
	CONSTRAINT "call_count_key_id_day_kind_source_pk" PRIMARY KEY("key_id","day","kind","source")
);
--> statement-breakpoint
ALTER TABLE "call_count" ADD CONSTRAINT "call_count_key_id_api_key_id_fk" FOREIGN KEY ("key_id") REFERENCES "public"."api_key"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "call_count_day_idx" ON "call_count" USING btree ("day");