import type { H3Error, H3Event } from 'h3'
import { send, setResponseHeaders, setResponseStatus } from 'h3'

const FILES = /^\/(k|client)\//

interface ErrorAnswer {
  status?: number
  statusText?: string
  headers: Record<string, string>
  body: unknown
}

/**
 * Runs before Nuxt's own handler, which answers a browser with the whole error page. These
 * addresses are read by a <link>, a <script> or a font, and nobody sees a page there.
 */
export default async function fileErrors(
  error: H3Error,
  event: H3Event,
  {
    defaultHandler,
  }: {
    defaultHandler: (
      error: H3Error,
      event: H3Event,
      opts: { json: true },
    ) => ErrorAnswer | Promise<ErrorAnswer>
  },
): Promise<void> {
  if (event.handled || !FILES.test(event.path)) return
  // `json` matters in development, where the default is a page with the stack.
  const answer = await defaultHandler(error, event, { json: true })
  setResponseHeaders(event, answer.headers)
  setResponseStatus(event, answer.status, answer.statusText)
  await send(event, JSON.stringify(answer.body, null, 2))
}
