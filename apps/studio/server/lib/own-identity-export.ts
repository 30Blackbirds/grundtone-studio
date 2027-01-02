import { eq, sql } from 'drizzle-orm'
import type { Db } from '../db'
import {
  appUser,
  client,
  clientMember,
  fontLicenceAttestation,
  localAccount,
  localLink,
  orgInvitation,
  orgMember,
  organization,
  projectInvitation,
  userIdentity,
} from '../db/schema'
import { listSessions } from './oidc/sessions'

/** The identity part of a person's export, when Studio itself keeps the accounts. */
export async function ownIdentityExport(db: Db, userId: string, sessionIdleMs: number) {
  const [[user], passwords, identities, organizations, sessions] = await Promise.all([
    db
      .select({
        id: appUser.id,
        email: appUser.email,
        emailVerified: appUser.emailVerified,
        name: appUser.name,
        createdAt: appUser.createdAt,
        lastLoginAt: appUser.lastLoginAt,
        lastOrganizationId: appUser.lastOrganizationId,
      })
      .from(appUser)
      .where(eq(appUser.id, userId)),
    db
      .select({ createdAt: localAccount.createdAt })
      .from(localAccount)
      .where(eq(localAccount.userId, userId)),
    db
      .select({
        issuer: userIdentity.issuer,
        subject: userIdentity.subject,
        createdAt: userIdentity.createdAt,
      })
      .from(userIdentity)
      .where(eq(userIdentity.userId, userId)),
    db
      .select({
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        role: orgMember.role,
        memberSince: orgMember.createdAt,
      })
      .from(orgMember)
      .innerJoin(organization, eq(organization.id, orgMember.organizationId))
      .where(eq(orgMember.userId, userId)),
    listSessions(db, { sessionIdleMs }, userId, undefined),
  ])
  const orgInvitationView = {
    organizationId: orgInvitation.organizationId,
    email: orgInvitation.email,
    role: orgInvitation.role,
    createdAt: orgInvitation.createdAt,
    acceptedAt: orgInvitation.acceptedAt,
    revokedAt: orgInvitation.revokedAt,
  }
  // An unconfirmed address may be someone else's, and so may what was sent to it.
  const address = user?.emailVerified ? user.email?.toLowerCase() : undefined
  const [clients, sent, received, receivedToProjects, changes, fontLicences] = await Promise.all([
    db
      .select({
        id: client.id,
        name: client.name,
        organizationId: client.organizationId,
        role: clientMember.role,
        memberEmail: clientMember.memberEmail,
        memberName: clientMember.memberName,
        createdAt: clientMember.createdAt,
      })
      .from(clientMember)
      .innerJoin(client, eq(client.id, clientMember.clientId))
      .where(eq(clientMember.userId, userId)),
    db.select(orgInvitationView).from(orgInvitation).where(eq(orgInvitation.invitedBy, userId)),
    address
      ? db.select(orgInvitationView).from(orgInvitation).where(eq(orgInvitation.email, address))
      : [],
    address
      ? db
          .select({
            projectId: projectInvitation.projectId,
            role: projectInvitation.role,
            status: projectInvitation.status,
            createdAt: projectInvitation.createdAt,
          })
          .from(projectInvitation)
          .where(eq(sql`lower(${projectInvitation.email})`, address))
      : [],
    db
      .select({
        purpose: localLink.purpose,
        email: localLink.email,
        newEmail: localLink.newEmail,
        createdAt: localLink.createdAt,
        expiresAt: localLink.expiresAt,
      })
      .from(localLink)
      .where(eq(localLink.userId, userId)),
    db
      .select({
        projectId: fontLicenceAttestation.projectId,
        family: fontLicenceAttestation.family,
        file: fontLicenceAttestation.file,
        userEmail: fontLicenceAttestation.userEmail,
        acceptedAt: fontLicenceAttestation.acceptedAt,
      })
      .from(fontLicenceAttestation)
      .where(eq(fontLicenceAttestation.userId, userId)),
  ])
  return {
    user: user ?? {},
    accounts: [
      ...passwords.map((p) => ({ type: 'password', ...p })),
      ...identities.map((i) => ({ type: 'oidc', ...i })),
    ],
    organizations,
    clients,
    sessions: sessions.map(({ current: _, ...s }) => s),
    organizationInvitationsSent: sent,
    organizationInvitationsReceived: received,
    projectInvitationsReceived: receivedToProjects,
    waitingLinks: changes,
    fontLicenceAttestations: fontLicences,
  }
}
