import { describe, expect, it } from 'vitest'
import { scrubLinks } from './scrub-links'

describe('scrubLinks', () => {
  it('takes tokens and addresses out of every address in a report, and nothing else', () => {
    const event = {
      request: { url: 'https://studio.example.com/sign-in-link#token=abc-123&next=%2Forgs' },
      breadcrumbs: [{ data: { from: '/verify?email=joan%40example.com&token=abc-123', to: '/' } }],
      message: 'boom at /reset-password?token=abc-123, retry',
      count: 2,
    }
    const out = JSON.stringify(scrubLinks(event))
    expect(out).not.toContain('abc-123')
    expect(out).not.toContain('joan')
    expect(out).toContain('/sign-in-link#token=[removed]&next=%2Forgs')
    expect(out).toContain('"count":2')
  })

  it('removes the query parameters a trace carries as attributes', () => {
    const attributes = {
      'query.token': 'abc-123',
      'query.email': 'joan@example.com',
      'query.x': '1',
    }
    expect(scrubLinks({ attributes }).attributes).toEqual({
      'query.token': '[removed]',
      'query.email': '[removed]',
      'query.x': '1',
    })
  })

  it('survives a report that refers to itself', () => {
    const event: Record<string, unknown> = { url: '/verify?token=abc' }
    event.self = event
    expect(scrubLinks(event).url).toBe('/verify?token=[removed]')
  })
})
