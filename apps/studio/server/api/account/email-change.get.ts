import { createError, defineEventHandler, setHeader } from 'h3'
import { authMode } from '~~/server/lib/oidc/config'
import { waitingEmailChange } from '~~/server/lib/own-accounts/email-change'

defineRouteMeta({
  openAPI: {
    summary: 'The change of e-mail address that waits to be confirmed, or null.',
    description: "Only with Studio's own accounts (AUTH_MODE=local).",
    tags: ['Account'],
  },
})

export default defineEventHandler(async (event) => {
  if (authMode() !== 'local') throw createError({ statusCode: 404 })
  setHeader(event, 'Cache-Control', 'no-store')
  return { waiting: await waitingEmailChange(event) }
})
