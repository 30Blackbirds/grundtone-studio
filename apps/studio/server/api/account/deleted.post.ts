import { createError, defineEventHandler, getRequestHeader, readBody } from 'h3'
import { z } from 'zod'
import { db } from '~~/server/db'
import { forgetPerson } from '~~/server/lib/forget-person'

const bodySchema = z.object({
  userId: z.string().min(1),
})

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

defineRouteMeta({
  openAPI: {
    summary: 'Webhook from central auth after user deletion — scrubs Studio rows.',
    description:
      'Called by the central auth service after a user account is deleted. Removes project memberships and redacts denormalized email fields. Authenticated via ACCOUNT_DELETED_WEBHOOK_SECRET.',
    tags: ['Account'],
  },
})

export default defineEventHandler(async (event) => {
  const secret = process.env.ACCOUNT_DELETED_WEBHOOK_SECRET
  if (!secret) {
    throw createError({ statusCode: 503, statusMessage: 'Webhook not configured' })
  }

  const authHeader = getRequestHeader(event, 'authorization')
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice('Bearer '.length) : null
  if (!token || !safeEqual(token, secret)) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }

  const raw = await readBody(event)
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message })
  }

  const { userId } = parsed.data

  await forgetPerson(db, userId)

  return { ok: true, userId }
})
