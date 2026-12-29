import {
  createError,
  defineEventHandler,
  getCookie,
  getQuery,
  getRequestHeader,
  sendRedirect,
  setCookie,
} from 'h3'
import { db } from '~~/server/db'
import { oidcStateCookie, readCompanyConfig } from '~~/server/lib/oidc/config'
import { sendCompanyFailure } from '~~/server/lib/oidc/failure'
import { LOGIN_TTL_MS, startLogin } from '~~/server/lib/oidc/flow'
import { readSessionConfig } from '~~/server/lib/session-config'

// Starts a company sign-in. Only exists where one is set up.
export default defineEventHandler(async (event) => {
  const cfg = readCompanyConfig()
  if (!cfg) throw createError({ statusCode: 404 })
  const next = getQuery(event).next
  // A link on another site must not move someone from one account to another:
  // the sign-in page sends whoever is signed in on, and asks everyone else.
  const signedIn = getCookie(event, readSessionConfig().cookie.name)
  if (signedIn && getRequestHeader(event, 'sec-fetch-site') === 'cross-site')
    return sendRedirect(event, '/login', 302)
  try {
    const { url, state } = await startLogin(db, cfg, typeof next === 'string' ? next : undefined)
    const cookie = oidcStateCookie(cfg)
    setCookie(event, cookie.name, state, {
      httpOnly: true,
      secure: cookie.secure,
      sameSite: 'lax',
      path: '/',
      maxAge: LOGIN_TTL_MS / 1000,
    })
    return await sendRedirect(event, url, 302)
  } catch (err) {
    return sendCompanyFailure(event, err, next)
  }
})
