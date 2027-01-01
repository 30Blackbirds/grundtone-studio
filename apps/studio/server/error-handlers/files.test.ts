import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createApp, createError, eventHandler, send, setHeader, toNodeListener } from 'h3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fileErrors from './files'

// A real h3 server. Only Nitro's two sides are played: its default answer, and Nuxt's page, which
// is what comes when this handler leaves the error alone. That the built app uses the handler at
// all is not seen here; scripts/boot-smoke.sh asks the image.
const PAGE = '<!DOCTYPE html>page'
const asked: unknown[] = []

const app = createApp({
  onError: async (error, event) => {
    await fileErrors(error, event, {
      defaultHandler: (e, _event, opts) => {
        asked.push(opts)
        return {
          status: e.statusCode,
          // h3 has set the status already, so only another text shows that the answer's is used.
          statusText: `${e.statusMessage} by Nitro`,
          headers: { 'content-type': 'application/json', 'x-content-type-options': 'nosniff' },
          body: { error: true, statusCode: e.statusCode, message: e.message },
        }
      },
    })
    if (!event.handled) await send(event, PAGE, 'text/html')
  },
})
app.use(
  eventHandler((event) => {
    if (event.path.includes('busy')) setHeader(event, 'Retry-After', 7)
    throw createError({
      statusCode: event.path.includes('busy') ? 429 : 401,
      statusMessage: 'Refused',
    })
  }),
)
const server = createServer(toNodeListener(app))
let base = ''

beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => new Promise((done) => server.close(done)))

const get = (path: string, accept = 'text/html,*/*') => fetch(base + path, { headers: { accept } })

describe('errors for files', () => {
  it.each(['/k/pk_live_x/tokens.css', '/k/pk_live_x/fonts/inter.woff2', '/client/v9.js'])(
    'gives a browser a short answer for %s',
    async (path) => {
      const res = await get(path)
      expect(res.status).toBe(401)
      expect(res.statusText).toBe('Refused by Nitro')
      expect(res.headers.get('content-type')).toBe('application/json')
      expect(res.headers.get('x-content-type-options')).toBe('nosniff')
      expect(res.headers.get('access-control-allow-origin')).toBe('*')
      expect(await res.json()).toEqual({ error: true, statusCode: 401, message: 'Refused' })
    },
  )

  it('keeps what the route has set, and asks for JSON also in development', async () => {
    asked.length = 0
    const res = await get('/k/busy/tokens.css', '*/*')
    expect(res.status).toBe(429)
    expect(res.headers.get('retry-after')).toBe('7')
    expect(asked).toEqual([{ json: true }])
  })

  it.each(['/login', '/keys/k/x', '/clients', '/orgs/k/client/'])(
    'leaves the page %s to Nuxt',
    async (path) => {
      expect(await (await get(path)).text()).toBe(PAGE)
    },
  )
})
