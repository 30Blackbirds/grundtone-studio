import { createError, defineEventHandler, getCookie, setResponseHeader } from 'h3'
import { db } from '~~/server/db'
import { hasCompanySignIn } from '~~/server/lib/oidc/config'
import { resolveSession } from '~~/server/lib/oidc/sessions'
import { readSessionConfig } from '~~/server/lib/session-config'

// Who is signed in, for the UI. Only the fields the account pages show.
export default defineEventHandler(async (event) => {
  if (!hasCompanySignIn()) throw createError({ statusCode: 404 })
  setResponseHeader(event, 'cache-control', 'no-store')
  const cfg = readSessionConfig()
  const user = await resolveSession(db, cfg, getCookie(event, cfg.cookie.name))
  if (!user) return { user: null }
  return {
    user: {
      id: user.userId,
      email: user.email,
      emailVerified: user.emailVerified,
      name: user.name,
    },
  }
})
