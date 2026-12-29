import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createEvent, type H3Event } from 'h3'
import { vi } from 'vitest'

// Calls /api/auth/** in AUTH_MODE=local as a browser does: through the real
// auth middleware and the real route.
export const ORIGIN = 'https://studio.example.com'
export const COOKIE = '__Host-studio_account_session'

type Handler = (event: H3Event) => Promise<unknown>

export interface Sent {
  body?: unknown
  cookie?: string
  headers?: Record<string, string>
  address?: string
  /** Another route than /api/auth/**; `path` is then the whole path. */
  route?: unknown
  params?: Record<string, string>
}

let n = 0
/** A public address no other test has used, so the limits do not mix. */
export const randomAddress = () => `203.0.${Math.floor(++n / 250)}.${(n % 250) + 1}`

export async function send(method: string, path: string, sent: Sent = {}) {
  const middleware = (await import('~~/server/middleware/auth')).default as unknown as Handler
  const route = (sent.route ??
    (await import('~~/server/api/auth/[...]')).default) as unknown as Handler
  const socket = new Socket()
  Object.defineProperty(socket, 'remoteAddress', { value: sent.address ?? randomAddress() })
  const req = new IncomingMessage(socket)
  req.method = method
  req.url = sent.route ? path : `/api/auth/${path}`
  req.headers = {
    host: 'studio.example.com',
    origin: ORIGIN,
    'content-type': 'application/json',
    ...(sent.cookie ? { cookie: `${COOKIE}=${sent.cookie}` } : {}),
    ...sent.headers,
  }
  Object.assign(req, { body: sent.body })
  const res = new ServerResponse(req)
  const event = createEvent(req, res)
  event.context.params = sent.params
  await middleware(event)
  const out = await route(event).then(
    (body) => ({ status: 200, code: undefined as string | undefined, body }),
    (e: { statusCode?: number; data?: { code?: string } }) => ({
      status: e.statusCode ?? 500,
      code: e.data?.code,
      body: undefined as unknown,
    }),
  )
  const setCookie = [res.getHeader('set-cookie') ?? []].flat().map(String)
  const token = setCookie
    .map((c) => new RegExp(`^${COOKIE}=([^;]+)`).exec(c)?.[1])
    .find((v): v is string => Boolean(v))
  return { ...out, setCookie, token, retryAfter: res.getHeader('retry-after'), event }
}

export function stubOwnAccountsEnv(): void {
  vi.stubEnv('AUTH_MODE', 'local')
  vi.stubEnv('AUTHORIZER', 'local')
  vi.stubEnv('AUTH_SECRET', 'test-only-'.repeat(5))
  vi.stubEnv('NUXT_PUBLIC_APP_URL', ORIGIN)
  vi.stubEnv('AUTH_ISSUER', '')
  vi.stubEnv('AUTH_INTERNAL_URL', '')
  vi.stubEnv('OIDC_ISSUER', '')
}
