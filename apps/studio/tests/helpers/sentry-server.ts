import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { vi } from 'vitest'

type Sdk = typeof import('@sentry/nuxt')
type Options = NonNullable<Parameters<Sdk['init']>[0]>

/** The real SDK, tracing every request and keeping what it would send in `sent`. */
export function recordingSdk(sdk: Sdk, sent: string[], over: Partial<Options> = {}): Sdk {
  return {
    ...sdk,
    init: (options: Options) =>
      sdk.init({
        ...options,
        ...over,
        tracesSampleRate: 1,
        transport: () => ({
          send: async (envelope: unknown) => {
            sent.push(JSON.stringify(envelope))
            return {}
          },
          flush: async () => true,
        }),
      }),
  }
}

/** One request with a body, handled with an error, under the server's own Sentry settings. */
export async function signInAndFail(sent: string[]): Promise<string> {
  vi.stubEnv('NUXT_PUBLIC_SENTRY_DSN', 'https://key@sentry.example.com/1')
  await import('../../sentry.server.config')
  const { captureException, flush } = await import('@sentry/nuxt')
  const server = http.createServer(async (req, res) => {
    await new Promise((done) => req.on('data', () => {}).on('end', done))
    captureException(new Error('boom'))
    res.end('ok')
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  await new Promise<void>((done, fail) => {
    const { port } = server.address() as AddressInfo
    const headers = { 'content-type': 'application/json' }
    http
      .request({ host: '127.0.0.1', port, method: 'POST', path: '/sign-in', headers }, (res) =>
        res.resume().on('end', done),
      )
      .on('error', fail)
      .end(JSON.stringify({ word: ['typed', 'by', 'joan'].join('-') }))
  })
  await flush(2000)
  await new Promise((done) => server.close(done))
  return sent.join('\n')
}
