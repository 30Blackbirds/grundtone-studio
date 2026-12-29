import { describe, expect, it } from 'vitest'
import { parseKeyDomains } from './key-domains'

describe('parseKeyDomains', () => {
  it.each([
    ['acme.com', 'acme.com'],
    ['ACME.com', 'acme.com'],
    ['https://acme.com/', 'acme.com'],
    ['http://localhost:3000', 'localhost:3000'],
    ['*.acme.com', '*.acme.com'],
    // A browser sends the ASCII form, so that is what must be stored.
    ['blåbær.dk', 'xn--blbr-roah.dk'],
  ])('%s is stored as %s', (text, host) => {
    expect(parseKeyDomains(text)).toEqual({ domains: [host], wrong: [] })
  })

  it('takes lines, commas and spaces, and drops repeats', () => {
    expect(parseKeyDomains('acme.com, shop.acme.com\n\nacme.com').domains).toEqual([
      'acme.com',
      'shop.acme.com',
    ])
  })

  it.each(['acme.com/shop', '*', 'acme.*', 'https://', 'me@acme.com'])(
    '%s can never match, and is named',
    (text) => {
      expect(parseKeyDomains(text)).toEqual({ domains: [], wrong: [text] })
    },
  )

  it('nothing written is no limit, not an error', () => {
    expect(parseKeyDomains('  \n')).toEqual({ domains: [], wrong: [] })
  })
})
