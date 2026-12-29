import { createError, defineEventHandler, getRouterParam, setHeader } from 'h3'
import { assetContentType } from '~~/server/lib/asset-upload'
import { requireProjectAccess } from '~~/server/lib/project-access'
import { getObjectAsBuffer, paths } from '~~/server/lib/storage'

// The files of a brand for the preview in Studio, before they are published.
// Apps never use this: they read published files from /k/{key}/.

defineRouteMeta({
  openAPI: {
    summary: 'A logo or font file of a brand, the draft first. Needs viewer.',
    description:
      'For the preview in Studio. Answers with the file in the draft, else the published one, ' +
      'else 404. Never cached, and never served to other sites.',
    tags: ['Assets'],
  },
})

export default defineEventHandler(async (event) => {
  const projectId = getRouterParam(event, 'projectId')
  const file = getRouterParam(event, 'file')
  const contentType = file ? assetContentType(file) : null
  if (!projectId || !file || !contentType) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }
  await requireProjectAccess(event, projectId, 'viewer')

  const p = paths(projectId)
  const body =
    (await getObjectAsBuffer(p.draftAsset(file))) ?? (await getObjectAsBuffer(p.currentAsset(file)))
  if (!body) throw createError({ statusCode: 404, statusMessage: 'Not found' })

  setHeader(event, 'Content-Type', contentType)
  setHeader(event, 'Cache-Control', 'private, no-store')
  setHeader(event, 'Cross-Origin-Resource-Policy', 'same-origin')
  // An SVG opened on its own runs on Studio's origin; same defence as /k.
  setHeader(event, 'X-Content-Type-Options', 'nosniff')
  setHeader(event, 'Content-Security-Policy', "sandbox; default-src 'none'")
  return body
})
