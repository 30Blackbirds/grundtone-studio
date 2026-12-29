import type { Db } from '../../db'
import { auditLog, orgMember } from '../../db/schema'
import { auditRow } from '../audit'
import { BootstrapError, findOrCreateOrg, holdOwner, parseOwnerEmail } from '../oidc/bootstrap'
import { createLink, linkUrl } from './links'
import { findOrCreatePerson, isReady } from './people'

/**
 * Makes a person with an own account owner of an organisation, creating both
 * when they do not exist. Only the operator can: there is no first person who
 * takes a new Studio. The link is for choosing a password; null when the person
 * already has one.
 */
export async function makeOwner(
  db: Db,
  appUrl: string,
  input: { email: string; orgSlug: string; orgName?: string; personName?: string },
): Promise<{ organizationId: string; created: boolean; link: string | null }> {
  const email = parseOwnerEmail(input.email)
  const name = input.personName?.trim() || undefined
  if (name && name.length > 200) throw new BootstrapError('the name of the person is too long')
  return db.transaction(async (tx) => {
    const user = await findOrCreatePerson(tx, { email, name })
    if (!user) throw new BootstrapError('the person with that address is disabled')
    await holdOwner(tx, user.id)
    const { org, created } = await findOrCreateOrg(tx, input)
    await tx
      .insert(orgMember)
      .values({ organizationId: org.id, userId: user.id, role: 'owner' })
      .onConflictDoUpdate({
        target: [orgMember.organizationId, orgMember.userId],
        set: { role: 'owner' },
      })
    await tx.insert(auditLog).values(
      auditRow(null, {
        organizationId: org.id,
        action: 'member.added',
        targetType: 'organization',
        targetId: org.id,
        targetLabel: email,
        actorEmail: 'operator',
      }),
    )
    const link = isReady(user)
      ? null
      : linkUrl(appUrl, 'password', await createLink(tx, user, 'password'))
    return { organizationId: org.id, created, link }
  })
}
