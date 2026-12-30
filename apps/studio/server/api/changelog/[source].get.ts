import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { changelogHtml } from '~~/server/lib/changelog'

// Map URL-safe source IDs to repo-relative file paths. Resolved from
// process.cwd() in dev (apps/studio/) and from /app in the prod Dockerfile
// (we copy both CHANGELOG.md files into the runtime image at build time).
const SOURCES = {
  studio: 'CHANGELOG.md',
  sdk: 'packages/saas-client/CHANGELOG.md',
} as const

type Source = keyof typeof SOURCES

function resolveSource(source: Source): string[] {
  return [resolve(process.cwd(), '../..', SOURCES[source]), resolve(process.cwd(), SOURCES[source])]
}

defineRouteMeta({
  openAPI: {
    summary:
      'Henter CHANGELOG.md (studio eller sdk) og returnerer renderet HTML + rå markdown til changelog-siden.',
    description:
      'Læser CHANGELOG.md for den valgte kilde (studio eller sdk) og returnerer både renderet HTML og rå markdown til changelog-siden.',
    tags: ['System'],
  },
})

export default defineEventHandler(async (event) => {
  const source = getRouterParam(event, 'source') as Source | undefined
  if (!source || !(source in SOURCES)) {
    throw createError({ statusCode: 404, statusMessage: 'Unknown changelog source' })
  }

  for (const path of resolveSource(source)) {
    try {
      const md = await readFile(path, 'utf-8')
      setHeader(event, 'Cache-Control', 'public, max-age=300, must-revalidate')
      return { source, html: await changelogHtml(md), markdown: md }
    } catch {
      continue
    }
  }

  return { source, html: '', markdown: '' }
})
