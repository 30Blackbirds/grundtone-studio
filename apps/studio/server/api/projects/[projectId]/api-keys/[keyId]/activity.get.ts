import { loadKey, requireKeyAccess } from '~~/server/lib/key-access'

defineRouteMeta({
  openAPI: {
    summary: 'Seneste kald med en API-nøgle; kræver projekt-editor.',
    description:
      'Hvornår nøglen sidst blev brugt. For en testnøgle også domænet, når browseren sendte et, og om det blev afvist, fordi det ikke er på nøglens liste; klar inden for få sekunder. For andre nøgler er tiden højst en time gammel, og `domain` er null. En stoppet nøgle svarer 404.',
    tags: ['API-keys'],
  },
})

export default defineEventHandler(async (event) => {
  const projectId = getRouterParam(event, 'projectId')
  const keyId = getRouterParam(event, 'keyId')
  if (!projectId || !keyId) {
    throw createError({ statusCode: 400, statusMessage: 'projectId and keyId required' })
  }

  const key = await loadKey(await requireKeyAccess(event, projectId), keyId)
  if (key.revokedAt) throw createError({ statusCode: 404, statusMessage: 'API key not found' })

  setHeader(event, 'Cache-Control', 'no-store')
  return { lastUsedAt: key.lastUsedAt, domain: key.lastDomain, refused: key.lastRefused }
})
