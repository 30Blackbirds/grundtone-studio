import type { Db } from '../../db'
import { auditAccount } from './account-audit'
import { createLink, findLinkUser, linkUrl, LINK_TTL_MS, type LinkPurpose } from './links'

export class OperatorLinkError extends Error {}

export const isLinkPurpose = (value: string | undefined): value is LinkPurpose =>
  Object.hasOwn(LINK_TTL_MS, value ?? '')

/**
 * A link made by the operator, for a Studio without a mail server. The person
 * gets it from the operator, and it works as one from an e-mail does.
 */
export async function makeOperatorLink(
  db: Db,
  appUrl: string,
  input: { email: string; purpose: LinkPurpose },
): Promise<string> {
  return db.transaction(async (tx) => {
    const user = await findLinkUser(tx, input.email.trim().toLowerCase())
    if (!user) throw new OperatorLinkError('no enabled person with an own account has that address')
    if (input.purpose === 'sign-in' && !user.emailVerified)
      throw new OperatorLinkError('the address is not confirmed yet; use --for confirm')
    if (input.purpose === 'confirm' && user.emailVerified)
      throw new OperatorLinkError('the address is already confirmed')
    const token = await createLink(tx, user, input.purpose)
    await auditAccount(tx, null, user, 'account.link_created', { actorEmail: 'operator' })
    return linkUrl(appUrl, input.purpose, token)
  })
}
