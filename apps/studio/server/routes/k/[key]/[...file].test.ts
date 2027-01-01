import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fakeEvent, mockH3, type FakeEvent } from '~~/tests/helpers/endpoint-fixtures'

// Each test sets up the rows it wants the handler to see. The db mock is the
// same shape as the real Drizzle chain — select().from().innerJoin().where()
// resolves to whatever the current test pushed in.
interface KeyRow {
  id: string
  projectId: string
  organizationId: string
  allowedOrigins: string[]
  rateLimit: number
  keyType: string
  environment: string
}
let nextDbRows: KeyRow[] = []
// Suspension rows (kontrakt §8a): select().from().where() without innerJoin
// resolves to these — empty = org not suspended.
let nextSuspensionRows: { cdnGraceUntil: Date }[] = []

// Storage map: tests pre-set the bytes that getObjectAsString should return
// for each blob key. Missing key → null (handler returns 404).
const storage = new Map<string, string>()

let cdnBase = ''
vi.stubGlobal('useRuntimeConfig', () => ({ public: { cdnBase } }))

vi.mock('h3', () => mockH3())
vi.mock('drizzle-orm', () => ({
  and: () => null,
  eq: () => null,
  isNull: () => null,
  isNotNull: () => null,
}))
vi.mock('~~/server/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: () => Promise.resolve(nextDbRows),
        }),
        where: () => Promise.resolve(nextSuspensionRows),
      }),
    }),
  },
}))
vi.mock('~~/server/db/schema', () => ({
  apiKey: {
    id: 'key_id',
    projectId: 'project_id',
    allowedOrigins: 'allowed_origins',
    rateLimit: 'rate_limit',
    keyHash: 'key_hash',
    keyType: 'key_type',
    environment: 'environment',
    revokedAt: 'revoked_at',
  },
  project: { id: 'id', organizationId: 'organization_id' },
  orgSuspension: { organizationId: 'organization_id', cdnGraceUntil: 'cdn_grace_until' },
}))
// KH-987: the usage signal is mocked so the cell can read WHETHER the route
// records the use, not how the record is stored — that is key-usage.test.ts.
const recordedUses: string[] = []
const testKeyCalls: object[] = []
vi.mock('~~/server/lib/key-usage', async (original) => ({
  ...(await original<typeof import('~~/server/lib/key-usage')>()),
  recordKeyUse: (hash: string) => {
    recordedUses.push(hash)
  },
  recordTestKeyUse: (_hash: string, call: object) => {
    testKeyCalls.push(call)
  },
}))
// How a call is counted is call-counts.test.ts; here only that it is, and as what.
const counted: [string, string][] = []
const loads: unknown[][] = []
vi.mock('~~/server/lib/call-counts', async (original) => ({
  ...(await original<typeof import('~~/server/lib/call-counts')>()),
  countCall: (_event: unknown, keyId: string, kind: string) => counted.push([keyId, kind]),
  countLoad: (
    keyId: string,
    limit: number,
    { ok, remaining }: { ok: boolean; remaining: number },
  ) => loads.push([keyId, limit, ok, remaining]),
}))
// What the draft holds is draft-files.test.ts; here only when it is asked.
let draft: Record<string, string> | null = null
vi.mock('~~/server/lib/draft-files', () => ({
  draftFile: async (_projectId: string, file: string) =>
    draft ? (draft[file] ?? null) : undefined,
}))
// The CDN in front: what it would do when it is told to forget.
let onPurge: (projectId: string, opts?: unknown) => void = () => {}
vi.mock('~~/server/lib/bunny', () => ({
  purgeProjectCdn: async (projectId: string, opts?: unknown) => onPurge(projectId, opts),
}))
// Lets a test change the world while a read is on its way.
let duringRead: (() => void) | null = null
vi.mock('~~/server/lib/storage', () => ({
  paths: (projectId: string) => ({
    currentJson: `p/${projectId}/current.json`,
    currentCss: `p/${projectId}/current.css`,
    currentAsset: (name: string) => `p/${projectId}/current/${name}`,
  }),
  getObjectAsString: async (key: string) => {
    const found = storage.get(key) ?? null
    const then = duringRead
    duringRead = null
    then?.()
    return found
  },
  getObjectAsBuffer: (key: string) => {
    const v = storage.get(key)
    return Promise.resolve(v === undefined ? null : Buffer.from(v))
  },
}))

const { clearBrand, clearKey, forgetBrand } = await import('~~/server/lib/served')
const { hashApiKey } = await import('~~/server/lib/api-keys')
const handler = (await import('./[...file].get')).default as unknown as (
  event: FakeEvent,
) => Promise<unknown>

// Distinct key + projectId per test isolates the module-scoped TTLCache +
// sliding-window rate limiter that the handler stitches across calls.
let testCounter = 0
function fresh(opts: Partial<KeyRow> = {}): { key: string; projectId: string; row: KeyRow } {
  testCounter += 1
  const key = `pk_live_${testCounter.toString().padStart(4, '0')}`
  const projectId = `proj-${testCounter}`
  const row: KeyRow = {
    id: `key-${testCounter}`,
    projectId,
    organizationId: `org-${testCounter}`,
    allowedOrigins: opts.allowedOrigins ?? [],
    rateLimit: opts.rateLimit ?? 1000,
    keyType: opts.keyType ?? 'publishable',
    environment: opts.environment ?? 'live',
  }
  return { key, projectId, row }
}

beforeEach(() => {
  nextDbRows = []
  nextSuspensionRows = []
  storage.clear()
  onPurge = () => {}
  duringRead = null
  draft = null
  counted.length = loads.length = 0
})

describe('counting calls', () => {
  it.each([
    ['tokens.css', 'theme'],
    ['logo.svg', 'image'],
    ['fonts/basalt.woff2', 'font'],
  ])('counts %s for its key as %s', async (file, kind) => {
    const { key, row } = fresh()
    nextDbRows = [row]
    await handler(fakeEvent({ params: { key, file } })).catch(() => {})
    expect(counted).toEqual([[row.id, kind]])
  })

  it('counts a call that is refused, by the limit and by the site', async () => {
    const { key, row } = fresh({ rateLimit: 1, allowedOrigins: ['basalt.dk'] })
    nextDbRows = [row]
    const call = () =>
      handler(
        fakeEvent({
          params: { key, file: 'tokens.css' },
          headers: { origin: 'https://granit.dk' },
        }),
      )
    await expect(call()).rejects.toMatchObject({ statusCode: 403 })
    await expect(call()).rejects.toMatchObject({ statusCode: 429 })
    expect(counted).toHaveLength(2)
    expect(loads).toEqual([
      [row.id, 1, true, 0],
      [row.id, 1, false, 0],
    ])
  })

  it('counts nothing for a key that does not exist', async () => {
    await expect(
      handler(fakeEvent({ params: { key: 'pk_live_nobody', file: 'tokens.css' } })),
    ).rejects.toMatchObject({ statusCode: 401 })
    expect(counted).toEqual([])
  })
})

describe('GET /k/[key]/[file]', () => {
  it('404s when key or file is missing', async () => {
    await expect(handler(fakeEvent({ params: {} }))).rejects.toMatchObject({ statusCode: 404 })
  })

  it('404s on a file name outside the allowlist', async () => {
    await expect(
      handler(fakeEvent({ params: { key: 'pk_test_x', file: 'evil.js' } })),
    ).rejects.toMatchObject({ statusCode: 404 })
  })

  it('401s when the API key hash does not resolve to a row', async () => {
    nextDbRows = [] // no matching row → 401
    await expect(
      handler(fakeEvent({ params: { key: 'pk_test_unknown', file: 'tokens.json' } })),
    ).rejects.toMatchObject({ statusCode: 401 })
  })

  it('404s when the storage blob is missing (project not published yet)', async () => {
    const { key, row } = fresh()
    nextDbRows = [row]
    await expect(
      handler(fakeEvent({ params: { key, file: 'tokens.json' } })),
    ).rejects.toMatchObject({ statusCode: 404, message: expect.stringContaining('Not published') })
  })

  it('returns tokens.json with content-type, cache-control, CORS and an ETag', async () => {
    const { key, projectId, row } = fresh()
    nextDbRows = [row]
    storage.set(`p/${projectId}/current.json`, '{"colors":{"primary":"#000"}}')
    const event = fakeEvent({ params: { key, file: 'tokens.json' } })
    const body = await handler(event)
    expect(body).toBe('{"colors":{"primary":"#000"}}')
    expect(event.responseHeaders['content-type']).toBe('application/json')
    expect(event.responseHeaders['cache-control']).toBe('public, max-age=60, must-revalidate')
    expect(event.responseHeaders['access-control-allow-origin']).toBe('*')
    expect(event.responseHeaders.etag).toMatch(/^"[a-f0-9]{16}"$/)
  })

  it('returns tokens.css with the CSS content-type', async () => {
    const { key, projectId, row } = fresh()
    nextDbRows = [row]
    storage.set(`p/${projectId}/current.css`, ':root{--color-primary:#000}')
    const event = fakeEvent({ params: { key, file: 'tokens.css' } })
    await handler(event)
    expect(event.responseHeaders['content-type']).toBe('text/css')
  })

  it('reflects the request Origin into the CORS header and Vary: Origin', async () => {
    const { key, projectId, row } = fresh({ allowedOrigins: ['acme.com'] })
    nextDbRows = [row]
    storage.set(`p/${projectId}/current.json`, '{}')
    const event = fakeEvent({
      params: { key, file: 'tokens.json' },
      headers: { origin: 'https://acme.com' },
    })
    await handler(event)
    expect(event.responseHeaders['access-control-allow-origin']).toBe('https://acme.com')
    expect(event.responseHeaders.vary).toBe('Origin')
  })

  it('responds 304 when If-None-Match matches the served ETag', async () => {
    const { key, projectId, row } = fresh()
    nextDbRows = [row]
    storage.set(`p/${projectId}/current.json`, '{"v":1}')

    // First call: populate caches and capture the ETag we'll echo back.
    const first = fakeEvent({ params: { key, file: 'tokens.json' } })
    await handler(first)
    const etag = first.responseHeaders.etag
    expect(etag).toBeTruthy()

    // Second call with the same ETag should short-circuit to 304 + empty body.
    const second = fakeEvent({
      params: { key, file: 'tokens.json' },
      headers: { 'if-none-match': etag },
    })
    const body = await handler(second)
    expect(body).toBe('')
    expect(second.responseStatus).toBe(304)
  })

  it('403s when the request Origin is not in the allowlist', async () => {
    const { key, projectId, row } = fresh({ allowedOrigins: ['acme.com'] })
    nextDbRows = [row]
    storage.set(`p/${projectId}/current.json`, '{}')
    await expect(
      handler(
        fakeEvent({
          params: { key, file: 'tokens.json' },
          headers: { origin: 'https://evil.example' },
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 403 })
  })

  it('accepts wildcard subdomains via *.host patterns', async () => {
    const { key, projectId, row } = fresh({ allowedOrigins: ['*.acme.com'] })
    nextDbRows = [row]
    storage.set(`p/${projectId}/current.json`, '{}')
    const event = fakeEvent({
      params: { key, file: 'tokens.json' },
      headers: { origin: 'https://studio.acme.com' },
    })
    await expect(handler(event)).resolves.toBeTruthy()
  })

  it('keeps serving a suspended org while the CDN grace window is open', async () => {
    const { key, projectId, row } = fresh()
    nextDbRows = [row]
    nextSuspensionRows = [{ cdnGraceUntil: new Date(Date.now() + 60_000) }]
    storage.set(`p/${projectId}/current.json`, '{}')
    await expect(handler(fakeEvent({ params: { key, file: 'tokens.json' } }))).resolves.toBeTruthy()
  })

  it('410s once the CDN grace window has passed (ToS §10.2)', async () => {
    const { key, projectId, row } = fresh()
    nextDbRows = [row]
    nextSuspensionRows = [{ cdnGraceUntil: new Date(Date.now() - 1_000) }]
    storage.set(`p/${projectId}/current.json`, '{}')
    await expect(
      handler(fakeEvent({ params: { key, file: 'tokens.json' } })),
    ).rejects.toMatchObject({ statusCode: 410 })
  })

  it('429s after the per-key rate limit is exceeded', async () => {
    const { key, projectId, row } = fresh({ rateLimit: 2 })
    nextDbRows = [row]
    storage.set(`p/${projectId}/current.json`, '{}')

    // Two requests inside the limit succeed.
    await handler(fakeEvent({ params: { key, file: 'tokens.json' } }))
    await handler(fakeEvent({ params: { key, file: 'tokens.json' } }))

    // Third request trips the sliding window — handler raises 429 with a
    // Retry-After header so a well-behaved client can back off.
    const overLimit = fakeEvent({ params: { key, file: 'tokens.json' } })
    await expect(handler(overLimit)).rejects.toMatchObject({ statusCode: 429 })
    expect(overLimit.responseHeaders['retry-after']).toMatch(/^\d+$/)
  })

  // 🔴 SIK-010: denne assertion er ikke kosmetik. Fire kendte SVG-vektorer
  // (svg/onload, svg:script, SMIL animate/set) er inerte ALENE fordi dette
  // header sættes — saniteringen fanger dem ikke alle. Fjernes headeret,
  // bliver de til stored XSS på app-originet hvor session-cookies bor.
  // Se svg-sanitize.ts' filhoved. Testen skal fejle FØR en kunde opdager det.
  it('serves logo.svg from current/ with CSP sandbox + nosniff (brand-assets)', async () => {
    const { key, projectId, row } = fresh()
    nextDbRows = [row]
    storage.set(`p/${projectId}/current/logo.svg`, '<svg viewBox="0 0 24 24"/>')
    const event = fakeEvent({ params: { key, file: 'logo.svg' } })
    const body = (await handler(event)) as Buffer
    expect(Buffer.isBuffer(body)).toBe(true)
    expect(body.toString()).toContain('<svg')
    expect(event.responseHeaders['content-type']).toBe('image/svg+xml')
    expect(event.responseHeaders['content-security-policy']).toBe("sandbox; default-src 'none'")
    expect(event.responseHeaders['x-content-type-options']).toBe('nosniff')
    expect(event.responseHeaders.etag).toMatch(/^"[a-f0-9]{16}"$/)
  })

  it('serves custom font files under fonts/ with the woff2 content type', async () => {
    const { key, projectId, row } = fresh()
    nextDbRows = [row]
    storage.set(`p/${projectId}/current/fonts/asp-grotesk-400.woff2`, 'wOF2....')
    const event = fakeEvent({
      params: { key, file: 'fonts/asp-grotesk-400.woff2' },
      headers: { origin: 'https://acme.example' },
    })
    await handler(event)
    expect(event.responseHeaders['content-type']).toBe('font/woff2')
    expect(event.responseHeaders['x-content-type-options']).toBe('nosniff')
  })

  it('404s traversal-shaped and off-pattern asset paths', async () => {
    const { key, row } = fresh()
    nextDbRows = [row]
    for (const file of [
      'fonts/../../secrets.txt',
      'fonts/Æblegrød.woff2',
      'logo.gif',
      'current.json',
      'fonts/x.ttf',
    ]) {
      await expect(handler(fakeEvent({ params: { key, file } }))).rejects.toMatchObject({
        statusCode: 404,
      })
    }
  })

  it('does NOT add CSP/nosniff headers on token files (uændret kontrakt)', async () => {
    const { key, projectId, row } = fresh()
    nextDbRows = [row]
    storage.set(`p/${projectId}/current.json`, '{"colors":{}}')
    const event = fakeEvent({ params: { key, file: 'tokens.json' } })
    await handler(event)
    expect(event.responseHeaders['content-security-policy']).toBeUndefined()
  })

  // [infra] kunne ikke ramme et FAKTISK asset-svar gennem CDN'en (ingen
  // gyldig tenant-sti med et uploadet logo — featuren er ny og ubrugt), og
  // noterede ærligt at "header-sætning kan i princippet variere pr.
  // respons-vej". Denne test lukker netop det hul stærkere end ét curl ville:
  // den går ALLE asset-veje igennem, ikke bare den ene nogen tilfældigvis
  // rammer. Falder én af dem ud af CSP-stien, bliver det rødt her.
  it.each([
    ['logo.svg', 'image/svg+xml'],
    ['logo.png', 'image/png'],
    ['logo-dark.svg', 'image/svg+xml'],
    ['favicon.png', 'image/png'],
    ['app-icon.png', 'image/png'],
    ['fonts/heading-inter-400.woff2', 'font/woff2'],
    ['fonts/body-asp-grotesk-700.woff2', 'font/woff2'],
  ])('every asset response path carries CSP + nosniff: %s', async (file, contentType) => {
    const { key, projectId, row } = fresh()
    nextDbRows = [row]
    storage.set(`p/${projectId}/current/${file}`, 'x')
    // Origin med på alle veje: sådan ser et rigtigt browser-kald ud, og fonte
    // KRÆVER headeren (SIK-011). At logo/tokens også virker UDEN den er
    // dækket separat nedenfor — undtagelsen er bevidst, ikke et hul.
    const event = fakeEvent({ params: { key, file }, headers: { origin: 'https://acme.example' } })
    await handler(event)
    expect(event.responseHeaders['content-type']).toBe(contentType)
    expect(event.responseHeaders['content-security-policy']).toBe("sandbox; default-src 'none'")
    expect(event.responseHeaders['x-content-type-options']).toBe('nosniff')
  })

  // The limit is what the customer confirmed when uploading (SIK-011), and it is
  // for fonts alone: the other files must stay open to servers.
  const FONT = 'fonts/asp-grotesk-400.woff2'
  const askFont = (headers: Record<string, string>, allowedOrigins: string[] = []) => {
    const { key, projectId, row } = fresh({ allowedOrigins })
    nextDbRows = [row]
    storage.set(`p/${projectId}/current/${FONT}`, 'wOF2....')
    const event = fakeEvent({ params: { key, file: FONT }, headers })
    return { event, answer: handler(event) }
  }

  it.each([
    ['no headers', {}],
    ['only a Referer', { referer: 'https://acme.com/' }],
    ['opened as a page', { 'sec-fetch-dest': 'document', referer: 'https://acme.com/' }],
  ])('403s a font asked for with %s', async (_name, headers) => {
    await expect(askFont(headers as Record<string, string>).answer).rejects.toMatchObject({
      statusCode: 403,
      statusMessage: 'Fonts are only delivered to browsers',
    })
  })

  // What Safari sends. It has no Origin for fonts.
  const safari = (referer?: string) => ({
    host: 'studio.example',
    'sec-fetch-dest': 'font',
    ...(referer ? { referer } : {}),
  })

  it('serves a font to Safari, for every site to read', async () => {
    const { event, answer } = askFont(safari('https://acme.com/'))
    await expect(answer).resolves.toBeTruthy()
    expect(event.responseHeaders['access-control-allow-origin']).toBe('*')
  })

  it.each([
    ['a page on the list', 'https://acme.com/', true],
    ['a page not on the list', 'https://evil.example/', false],
    ['our stylesheet', 'https://studio.example/k/pk/tokens.css', true],
    ['our stylesheet at the CDN', 'https://cdn.example/', true],
    ['no page', undefined, true],
  ])('with a list of domains, Safari and %s', async (_name, referer, served) => {
    cdnBase = referer?.includes('cdn.') ? 'https://cdn.example' : ''
    const { answer } = askFont(safari(referer), ['acme.com'])
    await (served
      ? expect(answer).resolves.toBeTruthy()
      : expect(answer).rejects.toMatchObject({
          statusCode: 403,
          statusMessage: 'Origin not allowed',
        }))
  })

  it('serves the same font once an Origin is present', async () => {
    const { key, projectId, row } = fresh()
    nextDbRows = [row]
    storage.set(`p/${projectId}/current/fonts/asp-grotesk-400.woff2`, 'wOF2....')
    const event = fakeEvent({
      params: { key, file: 'fonts/asp-grotesk-400.woff2' },
      headers: { origin: 'https://acme.example' },
    })
    await expect(handler(event)).resolves.toBeTruthy()
    expect(event.responseHeaders['content-type']).toBe('font/woff2')
  })

  it.each(['tokens.json', 'tokens.css', 'logo.svg', 'logo.png'])(
    'keeps serving %s WITHOUT an Origin — server-til-server er tilladt her',
    async (file) => {
      const { key, projectId, row } = fresh()
      nextDbRows = [row]
      const blob = file.startsWith('tokens.')
        ? `p/${projectId}/current.${file.split('.')[1]}`
        : `p/${projectId}/current/${file}`
      storage.set(blob, '{}')
      await expect(handler(fakeEvent({ params: { key, file } }))).resolves.toBeTruthy()
    },
  )

  it('still applies the origin allowlist to fonts when one is configured', async () => {
    const { key, projectId, row } = fresh({ allowedOrigins: ['acme.com'] })
    nextDbRows = [row]
    storage.set(`p/${projectId}/current/fonts/asp-grotesk-400.woff2`, 'wOF2....')
    await expect(
      handler(
        fakeEvent({
          params: { key, file: 'fonts/asp-grotesk-400.woff2' },
          headers: { origin: 'https://evil.example' },
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 403 })
  })
})

describe('usage signal (KH-987)', () => {
  beforeEach(() => {
    recordedUses.length = 0
  })

  it('🔴 a request with a known key records the key as used', () => {
    // The riff's own accept criterion. Before this, `last_used_at` was read in
    // the key screen and written NOWHERE, so every key read "never used" — a
    // confident wrong answer, not an empty one.
    const { key, projectId, row } = fresh()
    nextDbRows = [row]
    storage.set(`p/${projectId}/current.json`, '{}')
    return handler(fakeEvent({ params: { key, file: 'tokens.json' } })).then(() => {
      expect(recordedUses).toHaveLength(1)
      // By hash, never the plaintext key that sits in the URL.
      expect(recordedUses[0]).not.toBe(key)
      expect(recordedUses[0]).toMatch(/^[a-f0-9]{64}$/)
    })
  })

  it('does NOT record a use for an unknown key', async () => {
    // The negative control. Without it the cell above passes on a route that
    // records every request, including the 401s — which would turn the column
    // into a record of guessing, not of use.
    nextDbRows = []
    await expect(
      handler(fakeEvent({ params: { key: 'pk_live_nope', file: 'tokens.json' } })),
    ).rejects.toThrow()
    expect(recordedUses).toEqual([])
  })

  it('records a use even when the request is then rate limited', async () => {
    // A key hammered past its limit is a key IN USE, and that is exactly what a
    // leaked-key investigation asks. Recording after the limiter would answer
    // "not used" about the loudest possible use.
    const { key, projectId, row } = fresh()
    nextDbRows = [{ ...row, rateLimit: 0 }]
    storage.set(`p/${projectId}/current.json`, '{}')
    await expect(handler(fakeEvent({ params: { key, file: 'tokens.json' } }))).rejects.toThrow()
    expect(recordedUses).toHaveLength(1)
  })
})

describe('org-scoped keys never reach the CDN path (KH-964)', () => {
  it('🔴 401s for a key with no projectId, even if the row is returned', () => {
    // A provisioning key (`prov_`) is org-scoped and the highest-privilege key
    // we mint. Today the inner join on `project` already drops it — but that
    // safety is a property of the JOIN, not of the handler, and a left join
    // would remove it silently. This drives the handler with a row that HAS no
    // projectId, which is what a broken query would hand it.
    const { key } = fresh()
    nextDbRows = [
      {
        projectId: null,
        organizationId: 'org-1',
        allowedOrigins: [],
        rateLimit: 1000,
      } as unknown as KeyRow,
    ]
    return expect(
      handler(fakeEvent({ params: { key, file: 'tokens.json' } })),
    ).rejects.toMatchObject({ statusCode: 401 })
  })
})

describe('clearing', () => {
  const css = (key: string) => handler(fakeEvent({ params: { key, file: 'tokens.css' } }))
  function brand() {
    const { key, projectId, row } = fresh()
    nextDbRows = [row]
    const path = `p/${projectId}/current.css`
    storage.set(path, 'old')
    return { key, projectId, path }
  }
  const stop = (projectId: string, key: string) =>
    clearKey(projectId, { keyHash: hashApiKey(key), keyPrefix: key.slice(0, 12) })

  it('control: without clearing, the old file is served', async () => {
    const { key, path } = brand()
    await css(key)
    storage.set(path, 'new')
    expect(await css(key)).toBe('old')
  })

  it('has forgotten the old file by the time the CDN is told', async () => {
    const { key, projectId, path } = brand()
    await css(key)
    storage.set(path, 'new')
    let fetchedByCdn: Promise<unknown> | undefined
    onPurge = () => (fetchedByCdn = css(key))
    clearBrand(projectId)
    expect(await fetchedByCdn).toBe('new')
  })

  it('does not let a read that was on its way bring the old file back', async () => {
    const { key, projectId, path } = brand()
    duringRead = () => {
      storage.set(path, 'new')
      clearBrand(projectId)
    }
    expect(await css(key)).toBe('new')
    expect(await css(key)).toBe('new')
  })

  it('refuses the keys of a deleted brand at the next request', async () => {
    const { key, projectId } = brand()
    expect(await css(key)).toBe('old')
    forgetBrand(projectId, [hashApiKey(key)])
    nextDbRows = []
    await expect(css(key)).rejects.toMatchObject({ statusCode: 401 })
  })

  it('leaves other brands alone', async () => {
    const other = brand()
    await css(other.key)
    storage.set(other.path, 'new')
    clearBrand(fresh().projectId)
    expect(await css(other.key)).toBe('old')
  })

  it('does not make a read for another brand start again', async () => {
    const { key, path } = brand()
    duringRead = () => {
      storage.set(path, 'new')
      clearBrand(fresh().projectId)
    }
    expect(await css(key)).toBe('old')
  })

  it('refuses a stopped key at the next request, and tells the CDN about that key only', async () => {
    const { key, projectId } = brand()
    await css(key)
    nextDbRows = []
    expect(await css(key)).toBe('old') // control: the key was remembered
    const told: unknown[] = []
    onPurge = (...a) => told.push(a)
    stop(projectId, key)
    await expect(css(key)).rejects.toMatchObject({ statusCode: 401 })
    expect(told).toEqual([[projectId, { keyPrefixes: [key.slice(0, 12)] }]])
  })
})

describe('a test key for apps', () => {
  const css = (key: string, headers = {}) => {
    const event = fakeEvent({ params: { key, file: 'tokens.css' }, headers })
    return { event, body: handler(event) }
  }
  function brand(over: Partial<KeyRow> = {}) {
    const { key, projectId, row } = fresh({ environment: 'test', ...over })
    nextDbRows = [row]
    const path = `p/${projectId}/current.css`
    storage.set(path, 'published')
    return { key, path }
  }

  it('says who asked, also when the site is refused, and does not count by the hour', async () => {
    testKeyCalls.length = recordedUses.length = 0
    const { key } = brand({ allowedOrigins: ['acme.com'] })
    await css(key, { origin: 'https://acme.com' }).body
    // A stylesheet link sends no Origin.
    await css(key, { referer: 'https://acme.com/shop' }).body
    await expect(css(key, { origin: 'https://acme.dk' }).body).rejects.toMatchObject({
      statusCode: 403,
    })
    expect(testKeyCalls).toEqual([
      { domain: 'acme.com', refused: false },
      { domain: 'acme.com', refused: false },
      { domain: 'acme.dk', refused: true },
    ])
    expect(recordedUses).toEqual([])
  })

  it('a live key never says who asked', async () => {
    testKeyCalls.length = 0
    const { key } = brand({ environment: 'live' })
    await css(key, { origin: 'https://acme.com' }).body
    expect(testKeyCalls).toEqual([])
  })

  it('gets the draft as it is at each request, and nobody may keep it', async () => {
    const { key } = brand()
    draft = { 'tokens.css': 'first' }
    const { event, body } = css(key)
    expect(await body).toBe('first')
    expect(event.responseHeaders['cache-control']).toBe('no-store')
    draft = { 'tokens.css': 'second' }
    expect(await css(key).body).toBe('second')
  })

  it('gets what is published when there is no draft, also not kept', async () => {
    const { key, path } = brand()
    const { event, body } = css(key)
    expect(await body).toBe('published')
    expect(event.responseHeaders['cache-control']).toBe('no-store')
    storage.set(path, 'published again')
    expect(await css(key).body).toBe('published again')
  })

  it('does not get the published logo when the draft has none', async () => {
    const { key, path } = brand()
    storage.set(path.replace('.css', '/logo.svg'), '<svg/>')
    draft = {}
    await expect(handler(fakeEvent({ params: { key, file: 'logo.svg' } }))).rejects.toMatchObject({
      statusCode: 404,
    })
  })

  it('says it when there is neither, and a cache may not keep that', async () => {
    const { key, path } = brand()
    storage.delete(path)
    const { event, body } = css(key)
    await expect(body).rejects.toMatchObject({ statusCode: 404, message: 'Not published yet' })
    expect(event.responseHeaders['cache-control']).toBe('no-store')
  })

  it('is refused on other domains, like any key', async () => {
    const { key } = brand({ allowedOrigins: ['acme.com'] })
    draft = { 'tokens.css': 'first' }
    await expect(css(key, { origin: 'https://evil.example' }).body).rejects.toMatchObject({
      statusCode: 403,
    })
  })

  it.each([
    { environment: 'live', keyType: 'publishable' },
    { environment: 'test', keyType: 'secret' },
  ])('is the only kind that sees the draft: not %o', async (kind) => {
    const { key } = brand(kind)
    draft = { 'tokens.css': 'first' }
    const { event, body } = css(key)
    expect(await body).toBe('published')
    expect(event.responseHeaders['cache-control']).toBe('public, max-age=60, must-revalidate')
  })
})
