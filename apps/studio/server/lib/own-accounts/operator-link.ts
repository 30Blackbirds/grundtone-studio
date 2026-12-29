import type { Db } from '../../db'
import { auditAccount } from './account-audit'
import { reopenInvitation } from './invited'
import { createLink, findLinkUser, linkUrl, LINK_TTL_MS, type LinkPurpose, type Tx } from './links'
import { findOrCreatePerson, isReady } from './people'

export class OperatorLinkError extends Error {}

export type OperatorPurpose = LinkPurpose | 'invitation'

export const isOperatorPurpose = (value: string | undefined): value is OperatorPurpose =>
  value === 'invitation' || Object.hasOwn(LINK_TTL_MS, value ?? '')

const BY_OPERATOR = { actorEmail: 'operator' }
const NOBODY = 'no enabled person with an own account has that address'

/**
 * A link made by the operator, for a Studio without a mail server. The person
 * gets it from the operator, and it works as one from an e-mail does.
 */
export async function makeOperatorLink(
  db: Db,
  appUrl: string,
  input: { email: string; purpose: OperatorPurpose },
): Promise<string> {
  const email = input.email.trim().toLowerCase()
  const { purpose } = input
  return db.transaction(async (tx) => {
    if (purpose === 'invitation') return invitationLink(tx, appUrl, email)
    const user = await findLinkUser(tx, email)
    if (!user) throw new OperatorLinkError(NOBODY)
    if (purpose === 'sign-in' && !user.emailVerified)
      throw new OperatorLinkError('the address is not confirmed yet; use --for confirm')
    if (purpose === 'confirm' && user.emailVerified)
      throw new OperatorLinkError('the address is already confirmed')
    const token = await createLink(tx, user, purpose)
    await auditAccount(tx, null, user, 'account.link_created', BY_OPERATOR)
    return linkUrl(appUrl, purpose, token)
  })
}

/** One link that takes an invited person all the way: choose a password, sign in, accept. */
async function invitationLink(tx: Tx, appUrl: string, email: string): Promise<string> {
  // The person first, then the invitation: the order everything else locks in.
  const user = await findOrCreatePerson(tx, { email })
  if (!user) throw new OperatorLinkError(NOBODY)
  const invitation = await reopenInvitation(tx, email)
  if (!invitation) throw new OperatorLinkError('no open invitation was sent to that address')
  await auditAccount(tx, null, user, 'account.link_created', BY_OPERATOR, [
    invitation.organizationId,
  ])
  if (isReady(user)) return appUrl + invitation.path
  const token = await createLink(tx, user, 'password')
  return linkUrl(appUrl, 'password', token, { next: invitation.path })
}
