CREATE TABLE "local_link" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"purpose" text NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "local_link" ADD CONSTRAINT "local_link_user_id_local_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."local_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "local_link_user_idx" ON "local_link" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "local_link_expires_idx" ON "local_link" USING btree ("expires_at");