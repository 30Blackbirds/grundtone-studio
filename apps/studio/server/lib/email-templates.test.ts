import { describe, it, expect } from 'vitest'
import {
  localeFromCookieHeader,
  confirmAccountEmail,
  magicLinkEmail,
  accountExistsEmail,
  finishAccountEmail,
  passwordChangedEmail,
  orgInviteEmail,
  projectInviteEmail,
  resetPasswordEmail,
  changeEmailConfirmationEmail,
} from './email-templates'

describe('localeFromCookieHeader', () => {
  it('returns the locale stored in i18n_locale', () => {
    expect(localeFromCookieHeader('i18n_locale=en')).toBe('en')
    expect(localeFromCookieHeader('i18n_locale=da')).toBe('da')
  })

  it('survives other cookies in the same header', () => {
    expect(localeFromCookieHeader('session=abc; i18n_locale=en; gb_consent=true')).toBe('en')
  })

  it('falls back to da when the cookie is missing or unknown', () => {
    expect(localeFromCookieHeader(undefined)).toBe('da')
    expect(localeFromCookieHeader('')).toBe('da')
    expect(localeFromCookieHeader('i18n_locale=klingon')).toBe('da')
    expect(localeFromCookieHeader('other=1')).toBe('da')
  })
})

describe('magicLinkEmail', () => {
  const args = { url: 'https://studio.grundtone.com/magic/abc' }

  it('renders Danish by default', () => {
    const m = magicLinkEmail(args)
    expect(m.subject).toBe('Log ind på Grundtone Studio')
    expect(m.text).toContain(args.url)
    expect(m.html).toContain(`href="${args.url}"`)
  })

  it('renders English when locale is en', () => {
    const m = magicLinkEmail(args, 'en')
    expect(m.subject).toBe('Sign in to Grundtone Studio')
    expect(m.text).toContain(args.url)
  })
})

describe("e-mails of Studio's own accounts", () => {
  const url = 'https://studio.example.com/verify#token=abc&email=joan%40example.com'

  it('the confirmation says to confirm only your own account, in both languages', () => {
    for (const [locale, warning] of [
      ['da', 'hvis det var dig'],
      ['en', 'only if that was you'],
    ] as const) {
      const m = confirmAccountEmail({ url }, locale)
      expect(m.text).toContain(url)
      expect(m.text).toContain(warning)
      expect(m.html).toContain(`href="${url.replace('&', '&amp;')}"`)
    }
  })

  it('a second sign-up says what to do, and that ignoring it is safe', () => {
    for (const [locale, only, safe] of [
      ['da', 'hvis du selv har bedt', 'er ikke ændret'],
      ['en', 'only if you asked', 'has not changed'],
    ] as const) {
      expect(finishAccountEmail({ url }, locale).text).toContain(only)
      expect(accountExistsEmail({ url }, locale).text).toContain(safe)
    }
  })

  it('the notice of a new password carries no link', () => {
    for (const locale of ['da', 'en'] as const)
      expect(passwordChangedEmail(locale).text).not.toContain('http')
  })
})

describe('orgInviteEmail', () => {
  it('escapes user-controlled strings in HTML', () => {
    const m = orgInviteEmail(
      {
        acceptUrl: 'https://studio.grundtone.com/invitations/1',
        orgName: 'Acme <script>alert(1)</script>',
        inviterDisplay: 'Bobby "Tables" Drop',
      },
      'en',
    )
    expect(m.html).not.toContain('<script>')
    expect(m.html).toContain('&lt;script&gt;')
    expect(m.html).toContain('&quot;Tables&quot;')
    // Subject stays plaintext — text-only context, no escape needed.
    expect(m.subject).toContain('Acme <script>')
  })
})

describe('resetPasswordEmail', () => {
  const url = 'https://studio.example.com/reset-password#token=abc'

  it('has the link, how long it works, and that ignoring it is safe', () => {
    for (const [locale, time, safe] of [
      ['da', '1 time', 'er ikke ændret'],
      ['en', '1 hour', 'has not changed'],
    ] as const) {
      const m = resetPasswordEmail({ url }, locale)
      expect(m.html).toContain(`href="${url}"`)
      expect(m.text).toContain(time)
      expect(m.text).toContain(safe)
    }
  })
})

describe('changeEmailConfirmationEmail', () => {
  it('names the new address and what to do when it was someone else', () => {
    const m = changeEmailConfirmationEmail(
      { url: 'https://x.test/a', newEmail: '<b>@x.test' },
      'en',
    )
    expect(m.text).toContain('<b>@x.test')
    expect(m.html).toContain('&lt;b&gt;@x.test')
    expect(m.text).toContain('choose a new password')
  })
})

describe('projectInviteEmail', () => {
  const args = {
    acceptUrl: 'https://studio.grundtone.com/invitations/project/1',
    projectName: 'Main',
    orgName: 'Acme',
    role: 'editor' as const,
    expiresInDays: 7,
  }

  it('localizes the role label per locale', () => {
    expect(projectInviteEmail(args, 'da').html).toContain('Redigerer')
    expect(projectInviteEmail(args, 'en').html).toContain('Editor')
  })

  it('mentions the expiry window in both locales', () => {
    expect(projectInviteEmail(args, 'da').text).toContain('7 dage')
    expect(projectInviteEmail(args, 'en').text).toContain('7 days')
  })
})
