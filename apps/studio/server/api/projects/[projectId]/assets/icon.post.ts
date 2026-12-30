import { createError, defineEventHandler, getQuery } from 'h3'
import { z } from 'zod'
import { storePicture } from '~~/server/lib/store-picture'

const querySchema = z.object({ kind: z.enum(['favicon', 'appIcon']) })

defineRouteMeta({
  openAPI: {
    summary: 'Stores a favicon or an app icon with the draft of a brand. Needs editor.',
    description:
      'The body is the bytes of one square SVG or PNG, at most 512 KB. A PNG has at least 48 ' +
      'pixels on each side for a favicon and 512 for an app icon. Answers with the name to put in ' +
      'the draft, or 400 with `too_large`, `unsupported_format`, `not_square` or `too_small`; the ' +
      'last two have the `width` and `height` of the picture.',
    tags: ['Assets'],
  },
})

export default defineEventHandler(async (event) => {
  const query = querySchema.safeParse(getQuery(event))
  if (!query.success) {
    throw createError({ statusCode: 400, statusMessage: 'kind must be favicon or appIcon' })
  }
  return storePicture(event, query.data.kind)
})
