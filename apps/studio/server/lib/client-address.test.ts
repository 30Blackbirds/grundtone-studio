import type { H3Event } from 'h3'
import { describe, expect, it } from 'vitest'
import { clientAddress } from './client-address'

const event = (remoteAddress: string | undefined, forwarded?: string) =>
  ({
    node: {
      req: {
        socket: { remoteAddress },
        headers: forwarded ? { 'x-forwarded-for': forwarded } : {},
      },
    },
  }) as unknown as H3Event

describe('clientAddress', () => {
  it('a direct visitor is their own connection, whatever they claim', () => {
    expect(clientAddress(event('203.0.113.7', '198.51.100.1'))).toBe('203.0.113.7')
  })
  it.each(['127.0.0.1', '::1', '10.0.0.4', '172.18.0.2', '192.168.1.1', '::ffff:172.18.0.2'])(
    'behind a proxy at %s: the address the proxy added last',
    (proxy) => {
      expect(clientAddress(event(proxy, '198.51.100.1, 203.0.113.7'))).toBe('203.0.113.7')
    },
  )
  it.each(['100.64.0.9', '169.254.1.1', 'fe80::1', 'fd00::2'])(
    'a proxy at %s is one too',
    (proxy) => {
      expect(clientAddress(event(proxy, '203.0.113.7'))).toBe('203.0.113.7')
    },
  )
  it('an IPv6 visitor is one network, however the address is written', () => {
    const same = ['2001:db8:0:7::1', '2001:0db8:0000:0007:ffff:1:2:3', '2001:DB8:0:7:a::']
    for (const a of same) expect(clientAddress(event(a))).toBe('2001:db8:0:7::/64')
    expect(clientAddress(event('10.0.0.4', '2001:db8:0:7::9'))).toBe('2001:db8:0:7::/64')
    expect(clientAddress(event('2001:db8:0:8::1'))).toBe('2001:db8:0:8::/64')
    expect(clientAddress(event('2001:db8::1'))).toBe('2001:db8:0:0::/64')
  })
  it('a proxy that says nothing, and no connection at all', () => {
    expect(clientAddress(event('10.0.0.4'))).toBe('10.0.0.4')
    expect(clientAddress(event(undefined))).toBe('unknown')
  })
})
