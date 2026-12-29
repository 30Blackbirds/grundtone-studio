import { defineEventHandler, setHeader } from 'h3'
import { db } from '~~/server/db'
import { listSessions } from '~~/server/lib/oidc/sessions'
import { requireOwnSession } from '~~/server/lib/own-session-request'

defineRouteMeta({
  openAPI: {
    summary: "The signed-in person's open sessions.",
    description:
      'Where the person is signed in: browser, start and last use. The id is not the session key. Not available to API keys, nor in better-auth mode.',
    tags: ['Account'],
  },
})

export default defineEventHandler(async (event) => {
  const { userId, cfg, token } = requireOwnSession(event)
  setHeader(event, 'Cache-Control', 'no-store')
  return { sessions: await listSessions(db, cfg, userId, token) }
})
