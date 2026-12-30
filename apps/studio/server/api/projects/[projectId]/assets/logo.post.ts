import { createError, defineEventHandler, getQuery } from 'h3'
import { z } from 'zod'
import { storePicture } from '~~/server/lib/store-picture'

const querySchema = z.object({ kind: z.enum(['logo', 'logoDark']).default('logo') })

defineRouteMeta({
  openAPI: {
    summary: 'Stores a logo with the draft of a brand. Needs editor.',
    description:
      'The body is the bytes of one SVG or PNG, at most 512 KB. `kind=logoDark` is the logo for ' +
      'dark pages. Answers with the name to put in the draft, or 400 with `too_large` or ' +
      '`unsupported_format`.',
    tags: ['Assets'],
  },
})

export default defineEventHandler(async (event) => {
  const query = querySchema.safeParse(getQuery(event))
  if (!query.success) {
    throw createError({ statusCode: 400, statusMessage: 'kind must be logo or logoDark' })
  }
  return storePicture(event, query.data.kind)
})
