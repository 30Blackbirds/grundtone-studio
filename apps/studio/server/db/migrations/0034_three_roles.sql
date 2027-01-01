CREATE TABLE "client_member" (
	"client_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"member_email" text,
	"member_name" text,
	"role" text NOT NULL,
	"invited_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_member_client_id_user_id_pk" PRIMARY KEY("client_id","user_id"),
	CONSTRAINT "client_member_role_known" CHECK ("client_member"."role" IN ('editor', 'viewer'))
);
--> statement-breakpoint
ALTER TABLE "org_invitation" DROP CONSTRAINT "org_invitation_role_known";--> statement-breakpoint
ALTER TABLE "org_member" DROP CONSTRAINT "org_member_role_known";--> statement-breakpoint
-- Five team roles become three: owner and manager are owner, admin is editor, member and
-- billing are viewer. An admin of a brand is owner of that brand. A manager by company
-- sign-in is editor: a sign-in never makes an owner, and could not take it back. The name of a role is
-- written in the activity of the team for every person it changes for, by nobody.
INSERT INTO "audit_log" ("organization_id", "action", "target_type", "target_id", "before", "after")
SELECT "organization_id", 'member.role_changed', 'member', "user_id",
	jsonb_build_object('role', "role"),
	jsonb_build_object('role', CASE WHEN "role" = 'admin' OR ("role" = 'manager' AND EXISTS (SELECT 1 FROM "org_member_claim" c WHERE c."organization_id" = "org_member"."organization_id" AND c."user_id" = "org_member"."user_id")) THEN 'editor' WHEN "role" = 'manager' THEN 'owner' ELSE 'viewer' END, 'reason', 'three_roles')
FROM "org_member" WHERE "role" <> 'owner';--> statement-breakpoint
UPDATE "org_member" SET "role" = CASE WHEN "role" = 'admin' OR ("role" = 'manager' AND EXISTS (SELECT 1 FROM "org_member_claim" c WHERE c."organization_id" = "org_member"."organization_id" AND c."user_id" = "org_member"."user_id")) THEN 'editor' WHEN "role" = 'manager' THEN 'owner' ELSE 'viewer' END WHERE "role" <> 'owner';--> statement-breakpoint
UPDATE "org_invitation" SET "role" = CASE "role" WHEN 'manager' THEN 'owner' WHEN 'admin' THEN 'editor' ELSE 'viewer' END WHERE "role" <> 'owner';--> statement-breakpoint
INSERT INTO "audit_log" ("organization_id", "action", "target_type", "target_id", "target_label", "before", "after")
SELECT p."organization_id", 'project.member.role_changed', 'project', p."id"::text, p."name",
	jsonb_build_object('role', m."role"),
	jsonb_build_object('role', 'owner', 'memberUserId', m."user_id", 'memberEmail', m."member_email", 'reason', 'three_roles')
FROM "project_member" m JOIN "project" p ON p."id" = m."project_id" WHERE m."role" = 'admin';--> statement-breakpoint
UPDATE "project_member" SET "role" = 'owner' WHERE "role" = 'admin';--> statement-breakpoint
UPDATE "project_invitation" SET "role" = 'owner' WHERE "role" = 'admin';--> statement-breakpoint
ALTER TABLE "org_invitation" ADD COLUMN "client_ids" uuid[];--> statement-breakpoint
ALTER TABLE "org_invitation" ADD COLUMN "project_ids" uuid[];--> statement-breakpoint
ALTER TABLE "client_member" ADD CONSTRAINT "client_member_client_id_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."client"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "client_member_user_idx" ON "client_member" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "org_invitation" ADD CONSTRAINT "org_invitation_one_reach" CHECK ("org_invitation"."client_ids" IS NULL OR "org_invitation"."project_ids" IS NULL);--> statement-breakpoint
ALTER TABLE "org_invitation" ADD CONSTRAINT "org_invitation_role_known" CHECK ("org_invitation"."role" IN ('owner', 'editor', 'viewer'));--> statement-breakpoint
ALTER TABLE "org_member" ADD CONSTRAINT "org_member_role_known" CHECK ("org_member"."role" IN ('owner', 'editor', 'viewer'));--> statement-breakpoint
ALTER TABLE "project_invitation" ADD CONSTRAINT "project_invitation_role_known" CHECK ("project_invitation"."role" IN ('owner', 'editor', 'viewer'));--> statement-breakpoint
ALTER TABLE "project_member" ADD CONSTRAINT "project_member_role_known" CHECK ("project_member"."role" IN ('owner', 'editor', 'viewer'));