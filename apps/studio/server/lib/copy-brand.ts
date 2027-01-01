import { createError, type H3Event } from 'h3'
import { db } from '~~/server/db'
import { fontLicenceAttestation } from '~~/server/db/schema'
import { referencedAssets } from '~~/server/lib/asset-upload'
import { createBrand } from '~~/server/lib/create-brand'
import { deleteBrand } from '~~/server/lib/delete-brand'
import { openToTeam } from '~~/server/lib/new-brand'
import { copyObject, paths } from '~~/server/lib/storage'
import { loadTokenSource } from '~~/server/lib/token-source'
import type { Tokens } from '~~/server/lib/tokens'
import { FONT_SLOTS } from '@grundtone-studio/brand-fonts'

export interface BrandCopy {
  from: { id: string; organizationId: string; clientId?: string | null }
  name: string
  user: { id: string; email: string | null }
  /** The confirmation for the brand's own font files. */
  fontLicence?: { version: string; acceptedAt: string }
}

/** One line for each font file the brand has uploaded itself. */
function ownFonts(tokens: Tokens) {
  return FONT_SLOTS.flatMap((slot) => {
    const font = tokens.typography?.slots?.[slot]
    if (font?.source !== 'custom') return []
    return Object.entries(font.files).map(([weight, file]) => ({
      slot,
      family: font.family,
      weight: Number(weight),
      file,
    }))
  })
}

/**
 * Makes a new brand with the theme the editor shows for another: its draft, or what
 * is live. Its files are its own, so the two never change each other. Keys, people
 * and versions stay behind. A copy that cannot get all its files goes again.
 */
export async function copyBrand(event: H3Event, { from, name, user, fontLicence }: BrandCopy) {
  const draft = await loadTokenSource(from.id, 'draft')
  const theme = draft ?? (await loadTokenSource(from.id, 'active'))
  const fonts = theme ? ownFonts(theme.tokens) : []
  if (fonts.length > 0 && !fontLicence) {
    throw createError({
      statusCode: 400,
      statusMessage: "Confirm the licence of the brand's own fonts for the copy",
      data: { code: 'licence_attestation_required' },
    })
  }

  const { project: copy } = await createBrand({
    organizationId: from.organizationId,
    name,
    client: from.clientId ? { id: from.clientId } : null,
    theme: theme && { tokens: theme.tokens, source: theme.source },
    userId: user.id,
  })

  try {
    // Proof before file, as when a font is uploaded (assets/font.post.ts).
    if (fonts.length > 0 && fontLicence) {
      await db.insert(fontLicenceAttestation).values(
        fonts.map((font) => ({
          ...font,
          projectId: copy.id,
          organizationId: from.organizationId,
          version: fontLicence.version,
          acceptedAt: new Date(fontLicence.acceptedAt),
          userId: user.id,
          userEmail: user.email,
        })),
      )
    }
    const source = paths(from.id)
    await Promise.all(
      (theme ? referencedAssets(theme.tokens) : []).map(({ name: file, contentType }) =>
        copyObject(
          draft ? source.draftAsset(file) : source.versionedAsset(theme!.version, file),
          paths(copy.id).draftAsset(file),
          { contentType, cacheControl: 'no-store' },
        ),
      ),
    )
  } catch (err) {
    // The kind of error only: its text can hold the name of a file.
    console.error(`[copy-brand] ${from.id} to ${copy.id} failed: ${(err as Error)?.name}`)
    await deleteBrand(copy, user.id)
    throw createError({
      statusCode: 502,
      statusMessage: 'The files of the brand could not be copied',
      data: { code: 'copy_failed' },
    })
  }

  await openToTeam(event, copy, user.id)
  return copy
}
