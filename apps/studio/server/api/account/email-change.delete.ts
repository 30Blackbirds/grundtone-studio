import { createError, defineEventHandler } from 'h3'
import { authMode } from '~~/server/lib/oidc/config'
import { cancelEmailChange } from '~~/server/lib/own-accounts/email-change'

defineRouteMeta({
  openAPI: {
    summary: 'Cancel a waiting change of e-mail address. Links already sent stop working.',
    description: "Only with Studio's own accounts (AUTH_MODE=local).",
    tags: ['Account'],
  },
})

export default defineEventHandler(async (event) => {
  if (authMode() !== 'local') throw createError({ statusCode: 404 })
  await cancelEmailChange(event)
  return { ok: true }
})
