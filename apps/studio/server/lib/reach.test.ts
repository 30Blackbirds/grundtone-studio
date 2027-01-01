import { describe, expect, it } from 'vitest'
import { canGiveReach } from './reach'

describe('canGiveReach', () => {
  it.each([
    ['local', 'local', true],
    ['oidc', 'local', true],
    ['better-auth', 'local', false],
    ['local', 'pdp', false],
  ])('sign-in %s with permissions %s: %s', (AUTH_MODE, AUTHORIZER, expected) => {
    expect(canGiveReach({ AUTH_MODE, AUTHORIZER })).toBe(expected)
  })
})
