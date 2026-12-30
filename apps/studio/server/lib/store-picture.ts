import { createError, getRouterParam, readRawBody, type H3Event } from 'h3'
import { hashedName, validateIconUpload, validateLogoUpload } from '~~/server/lib/asset-upload'
import { recordAuditEvent } from '~~/server/lib/audit'
import { requireProjectAccess } from '~~/server/lib/project-access'
import { paths, putObject } from '~~/server/lib/storage'
import { PICTURE_NAME, type Picture, type PictureFile } from '~~/utils/brand-files'

/**
 * Stores an uploaded picture with the draft's files and answers with its name.
 * The theme does not change here: the editor puts the name in the draft, and
 * publishing makes it live. The body is the bytes of the one file.
 */
export async function storePicture(event: H3Event, kind: Picture): Promise<PictureFile> {
  const projectId = getRouterParam(event, 'projectId')
  if (!projectId) throw createError({ statusCode: 400, statusMessage: 'projectId required' })
  const access = await requireProjectAccess(event, projectId, 'editor')

  const raw = await readRawBody(event, false)
  if (!raw || raw.length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'Empty body' })
  }
  const data = Buffer.isBuffer(raw) ? raw : Buffer.from(raw)
  const icon = kind === 'favicon' || kind === 'appIcon'
  const picture = icon ? validateIconUpload(data, kind) : validateLogoUpload(data)
  if (!picture.ok) {
    const { ok: _, error: code, ...size } = picture
    throw createError({
      statusCode: 400,
      statusMessage: `The picture was refused: ${code}`,
      data: { code, ...size },
    })
  }

  const file = hashedName(`${PICTURE_NAME[kind]}.${picture.type}`, picture.body)
  await putObject(paths(projectId).draftAsset(file), picture.body, {
    contentType: picture.contentType,
    cacheControl: 'no-store',
  })
  await recordAuditEvent(event, {
    organizationId: access.organization.id,
    action: icon ? 'asset.icon_uploaded' : 'asset.logo_uploaded',
    targetType: 'project',
    targetId: projectId,
    targetLabel: access.project.name,
    after: { kind, file, type: picture.type },
  })
  return { file, type: picture.type }
}
