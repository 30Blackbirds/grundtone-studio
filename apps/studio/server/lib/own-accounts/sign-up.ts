import { readBody, type H3Event } from 'h3'
import { z } from 'zod'
import { isSafeRelativePath } from '~~/lib/verify-flow'
import { db } from '../../db'
import { mailConfigured } from '../email'
import { accountExistsEmail, finishAccountEmail, type Locale } from '../email-templates'
import { assertSameOrigin, parseBody } from '../org-membership-input'
import { readOwnAccountsConfig } from './config'
import { guarded, refuse } from './http'
import { invitedAddress } from './invited'
import { createLink, linkUrl } from './links'
import { afterwards, assertMayAsk, assertMayMail, localeOf, send } from './mail'
import { findOrCreatePerson, isReady } from './people'

const newPerson = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().toLowerCase().max(320).email(),
  /** Where the person was going. For an invited person, the page of the invitation. */
  callbackURL: z.string().max(2000).optional(),
})
type NewPerson = z.infer<typeof newPerson>

/**
 * Create an account. The person chooses the password through the link in the
 * e-mail, which also confirms the address. The answer is the same when the
 * address already has an account, and it is given before that is looked up.
 */
export function signUp(event: H3Event) {
  return guarded('sign-up', async () => {
    assertSameOrigin(event)
    if (!mailConfigured()) refuse(501, 'mail_unavailable', 'This Studio cannot send e-mail')
    const { callbackURL, ...person } = parseBody(newPerson, await readBody(event))
    assertMayAsk(event)
    const next = isSafeRelativePath(callbackURL) ? callbackURL : undefined
    if (readOwnAccountsConfig().signUp === 'invite') {
      const invited = await invitedAddress(db, next)
      if (!invited) refuse(403, 'sign_up_closed', 'An invitation is needed')
      if (invited !== person.email)
        refuse(403, 'sign_up_other_address', 'The invitation is for another address')
    }
    // After the invitation, so a stranger cannot use up an invited person's tries.
    assertMayMail(event, 'sign-up', person.email)

    afterwards(event, () => register(person, localeOf(event), next))
    return { status: true }
  })
}

async function register(person: NewPerson, locale: Locale, next?: string): Promise<void> {
  const { appUrl } = readOwnAccountsConfig()
  const { email } = person
  const user = await db.transaction((tx) => findOrCreatePerson(tx, person))
  if (!user) return
  if (isReady(user)) {
    const url = `${appUrl}/login${next ? `?${new URLSearchParams({ redirect: next })}` : ''}`
    return send(email, accountExistsEmail({ url }, locale))
  }
  const url = linkUrl(appUrl, 'password', await createLink(db, user, 'password'), { next })
  await send(email, finishAccountEmail({ url }, locale))
}
