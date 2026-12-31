CREATE TABLE "key_load" (
	"key_id" uuid NOT NULL,
	"day" date NOT NULL,
	"busiest" integer NOT NULL,
	"limited" bigint NOT NULL,
	CONSTRAINT "key_load_key_id_day_pk" PRIMARY KEY("key_id","day")
);
--> statement-breakpoint
ALTER TABLE "key_load" ADD CONSTRAINT "key_load_key_id_api_key_id_fk" FOREIGN KEY ("key_id") REFERENCES "public"."api_key"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "key_load_day_idx" ON "key_load" USING btree ("day");