import type { H3Event } from 'h3'

// Server-side email templates, locale-aware. Lives in TypeScript instead of
// JSON/Vue-i18n because mails are rendered far from a Vue context — the
// fewer indirection layers, the fewer subtle escape/SSR bugs. When the
// template count grows past ~6, revisit (vue-email or mjml gives nicer HTML).

export type Locale = 'da' | 'en'
const DEFAULT_LOCALE: Locale = 'da'

function isLocale(value: string | null | undefined): value is Locale {
  return value === 'da' || value === 'en'
}

/** Extract the user's preferred locale from the cookie Nuxt-i18n sets. */
export function localeFromCookieHeader(header: string | null | undefined): Locale {
  if (!header) return DEFAULT_LOCALE
  const match = header.match(/(?:^|;\s*)i18n_locale=([^;]+)/)
  const v = match?.[1]
  return isLocale(v) ? v : DEFAULT_LOCALE
}

export function localeFromEvent(event: H3Event | undefined): Locale {
  if (!event) return DEFAULT_LOCALE
  return localeFromCookieHeader(getRequestHeader(event, 'cookie'))
}

export function localeFromRequest(request: Request | undefined): Locale {
  if (!request) return DEFAULT_LOCALE
  return localeFromCookieHeader(request.headers.get('cookie'))
}

/**
 * Better Auth passes a context object — not a raw Request — to its plugin
 * callbacks. The shape is unstable across BA versions, so we probe for the
 * cookie header in a few likely spots and fall back to the default locale.
 */
export function localeFromBetterAuthContext(ctx: unknown): Locale {
  if (!ctx || typeof ctx !== 'object') return DEFAULT_LOCALE
  const c = ctx as { request?: Request; headers?: Headers }
  const cookie = c.request?.headers.get('cookie') ?? c.headers?.get?.('cookie') ?? null
  return localeFromCookieHeader(cookie)
}

// HTML escape for any value that ends up inside an email body's html field.
// text bodies don't need escaping. Anything user-controlled — org names,
// project names, inviter names — flows through here before interpolation.
const HTML_ESCAPE: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}
function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => HTML_ESCAPE[c] ?? c)
}

export interface RenderedEmail {
  subject: string
  text: string
  html: string
}

// ─── Templates ──────────────────────────────────────────────────────────

/** A short e-mail: some text, one link, some more text. */
function linkEmail(subject: string, before: string, url: string, after: string): RenderedEmail {
  return {
    subject,
    text: [before, '', url, '', after].join('\n'),
    html: `<p>${esc(before)}</p><p><a href="${esc(url)}">${esc(url)}</a></p><p>${esc(after)}</p>`,
  }
}

export interface MagicLinkArgs {
  url: string
}

export function magicLinkEmail(
  { url }: MagicLinkArgs,
  locale: Locale = DEFAULT_LOCALE,
): RenderedEmail {
  return locale === 'da'
    ? linkEmail(
        'Log ind på Grundtone Studio',
        'Klik på linket nedenfor for at logge ind:',
        url,
        'Linket virker én gang og udløber om 10 minutter. Hvis du ikke har anmodet om dette, kan du ignorere e-mailen.',
      )
    : linkEmail(
        'Sign in to Grundtone Studio',
        'Click the link below to sign in:',
        url,
        "The link works once and expires in 10 minutes. If you didn't request this, ignore this email.",
      )
}

export function confirmAccountEmail(
  { url }: MagicLinkArgs,
  locale: Locale = DEFAULT_LOCALE,
): RenderedEmail {
  return locale === 'da'
    ? linkEmail(
        'Bekræft din e-mail til Grundtone Studio',
        'Der er oprettet en konto i Grundtone Studio med denne e-mailadresse. Bekræft kun, hvis det var dig:',
        url,
        'Linket virker én gang og udløber om 24 timer. Var det ikke dig, så ignorer e-mailen. Så kan ingen bruge kontoen.',
      )
    : linkEmail(
        'Confirm your email for Grundtone Studio',
        'An account in Grundtone Studio was made with this email address. Confirm it only if that was you:',
        url,
        "The link works once and expires in 24 hours. If it wasn't you, ignore this email. Then nobody can use the account.",
      )
}

/** For a new account, and for one that was asked for before but never finished. */
export function finishAccountEmail(
  { url }: MagicLinkArgs,
  locale: Locale = DEFAULT_LOCALE,
): RenderedEmail {
  return locale === 'da'
    ? linkEmail(
        'Gør din konto i Grundtone Studio færdig',
        'Der venter en konto i Grundtone Studio til denne e-mailadresse. Vælg en adgangskode for at bruge den. Gør det kun, hvis du selv har bedt om en konto:',
        url,
        'Linket virker én gang og udløber om 1 time. Var det ikke dig, så ignorer e-mailen. Så kan ingen bruge kontoen.',
      )
    : linkEmail(
        'Finish your Grundtone Studio account',
        'An account in Grundtone Studio is waiting for this email address. Choose a password to use it. Do so only if you asked for an account:',
        url,
        "The link works once and expires in 1 hour. If it wasn't you, ignore this email. Then nobody can use the account.",
      )
}

export function accountExistsEmail(
  { url }: MagicLinkArgs,
  locale: Locale = DEFAULT_LOCALE,
): RenderedEmail {
  return locale === 'da'
    ? linkEmail(
        'Du har allerede en konto i Grundtone Studio',
        'Nogen ville oprette en konto med denne e-mailadresse, men du har allerede en. Log ind her:',
        url,
        'Har du glemt adgangskoden, kan du vælge en ny på login-siden. Var det ikke dig, kan du ignorere e-mailen. Din konto er ikke ændret.',
      )
    : linkEmail(
        'You already have a Grundtone Studio account',
        'Someone tried to create an account with this email address, but you already have one. Sign in here:',
        url,
        "If you forgot the password, you can choose a new one on the sign-in page. If it wasn't you, ignore this email. Your account has not changed.",
      )
}

/** To the new address, when the current one has confirmed the change. */
export function newAddressEmail(
  { url }: MagicLinkArgs,
  locale: Locale = DEFAULT_LOCALE,
): RenderedEmail {
  return locale === 'da'
    ? linkEmail(
        'Bekræft din nye e-mail til Grundtone Studio',
        'Denne e-mailadresse skal bruges til en konto i Grundtone Studio. Bekræft kun, hvis det er din konto:',
        url,
        'Linket virker én gang og udløber om 24 timer. Var det ikke dig, så ignorer e-mailen. Så sker der ikke noget.',
      )
    : linkEmail(
        'Confirm your new email for Grundtone Studio',
        'This email address is to be used for a Grundtone Studio account. Confirm it only if the account is yours:',
        url,
        "The link works once and expires in 24 hours. If it wasn't you, ignore this email. Then nothing happens.",
      )
}

/** To the address a person has left. */
export function emailChangedEmail(locale: Locale = DEFAULT_LOCALE): RenderedEmail {
  const [subject, body] =
    locale === 'da'
      ? [
          'Din e-mail i Grundtone Studio er skiftet',
          'Din konto i Grundtone Studio bruger nu en anden e-mailadresse end denne. Var det ikke dig, så skriv straks til den, der driver Studio.',
        ]
      : [
          'Your Grundtone Studio email was changed',
          'Your Grundtone Studio account now uses another email address than this one. If it was not you, contact the person who runs Studio right away.',
        ]
  return { subject, text: body, html: `<p>${esc(body)}</p>` }
}

/** To an address someone wanted to change to, when it has an account of its own. */
export function addressTakenEmail(locale: Locale = DEFAULT_LOCALE): RenderedEmail {
  const [subject, body] =
    locale === 'da'
      ? [
          'Din e-mail har allerede en konto i Grundtone Studio',
          'Nogen ville bruge denne e-mailadresse til en anden konto i Grundtone Studio. Det kan ikke lade sig gøre, fordi adressen allerede har en konto. Var det dig, så slet først den konto, der har adressen. Var det ikke dig, kan du ignorere e-mailen. Din konto er ikke ændret.',
        ]
      : [
          'Your email already has a Grundtone Studio account',
          "Someone wanted to use this email address for another Grundtone Studio account. That is not possible, because the address already has an account. If it was you, delete the account that has the address first. If it wasn't you, ignore this email. Your account has not changed.",
        ]
  return { subject, text: body, html: `<p>${esc(body)}</p>` }
}

export function passwordChangedEmail(locale: Locale = DEFAULT_LOCALE): RenderedEmail {
  const [subject, body] =
    locale === 'da'
      ? [
          'Din adgangskode til Grundtone Studio er ændret',
          'Adgangskoden til din konto er ændret, og alle andre enheder er logget ud. Var det ikke dig, så vælg straks en ny med "Glemt adgangskode?" på login-siden.',
        ]
      : [
          'Your Grundtone Studio password was changed',
          'The password of your account was changed, and every other device is signed out. If it wasn\'t you, choose a new one now with "Forgot password?" on the sign-in page.',
        ]
  return { subject, text: body, html: `<p>${esc(body)}</p>` }
}

export interface OrgInviteArgs {
  acceptUrl: string
  orgName: string
  inviterDisplay: string
}

export function orgInviteEmail(
  args: OrgInviteArgs,
  locale: Locale = DEFAULT_LOCALE,
): RenderedEmail {
  const { acceptUrl, orgName, inviterDisplay } = args
  if (locale === 'da') {
    return {
      subject: `Invitation til ${orgName} på Grundtone Studio`,
      text: [
        `${inviterDisplay} har inviteret dig til ${orgName} på Grundtone Studio.`,
        '',
        'Accepter invitationen:',
        acceptUrl,
        '',
        'Hvis du ikke forventede dette, kan du ignorere e-mailen.',
      ].join('\n'),
      html: `
        <p>${esc(inviterDisplay)} har inviteret dig til <strong>${esc(orgName)}</strong> på Grundtone Studio.</p>
        <p><a href="${esc(acceptUrl)}">Accepter invitationen</a></p>
        <p>Hvis du ikke forventede dette, kan du ignorere e-mailen.</p>
      `,
    }
  }
  return {
    subject: `Invitation to ${orgName} on Grundtone Studio`,
    text: [
      `${inviterDisplay} invited you to ${orgName} on Grundtone Studio.`,
      '',
      'Accept the invitation:',
      acceptUrl,
      '',
      `If you didn't expect this, ignore this email.`,
    ].join('\n'),
    html: `
      <p>${esc(inviterDisplay)} invited you to <strong>${esc(orgName)}</strong> on Grundtone Studio.</p>
      <p><a href="${esc(acceptUrl)}">Accept the invitation</a></p>
      <p>If you didn't expect this, ignore this email.</p>
    `,
  }
}

export interface ProjectInviteArgs {
  acceptUrl: string
  projectName: string
  orgName: string
  role: 'viewer' | 'editor' | 'admin'
  expiresInDays: number
}

const PROJECT_ROLE_LABEL: Record<Locale, Record<ProjectInviteArgs['role'], string>> = {
  da: { viewer: 'Læser', editor: 'Redigerer', admin: 'Administrator' },
  en: { viewer: 'Viewer', editor: 'Editor', admin: 'Admin' },
}

export interface ResetPasswordArgs {
  url: string
  name?: string
}

export function resetPasswordEmail(
  args: ResetPasswordArgs,
  locale: Locale = DEFAULT_LOCALE,
): RenderedEmail {
  const { url, name } = args
  const greetingDa = name ? `Hej ${name},` : 'Hej,'
  const greetingEn = name ? `Hi ${name},` : 'Hi,'
  if (locale === 'da') {
    return {
      subject: 'Nulstil din adgangskode til Grundtone Studio',
      text: [
        greetingDa,
        '',
        'Du har anmodet om at nulstille din adgangskode. Klik på linket nedenfor:',
        '',
        url,
        '',
        'Linket udløber om 1 time. Hvis du ikke har anmodet om dette, kan du ignorere e-mailen.',
      ].join('\n'),
      html: `
        <p>${esc(greetingDa)}</p>
        <p>Du har anmodet om at nulstille din adgangskode. Klik på linket nedenfor:</p>
        <p><a href="${esc(url)}">Nulstil adgangskode</a></p>
        <p>Linket udløber om 1 time. Hvis du ikke har anmodet om dette, kan du ignorere e-mailen.</p>
      `,
    }
  }
  return {
    subject: 'Reset your Grundtone Studio password',
    text: [
      greetingEn,
      '',
      'You requested a password reset. Click the link below:',
      '',
      url,
      '',
      `The link expires in 1 hour. If you didn't request this, ignore this email.`,
    ].join('\n'),
    html: `
      <p>${esc(greetingEn)}</p>
      <p>You requested a password reset. Click the link below:</p>
      <p><a href="${esc(url)}">Reset password</a></p>
      <p>The link expires in 1 hour. If you didn't request this, ignore this email.</p>
    `,
  }
}

export interface ChangeEmailConfirmationArgs {
  url: string
  newEmail: string
}

export function changeEmailConfirmationEmail(
  args: ChangeEmailConfirmationArgs,
  locale: Locale = DEFAULT_LOCALE,
): RenderedEmail {
  const { url, newEmail } = args
  if (locale === 'da') {
    return {
      subject: 'Bekræft skift af e-mail på Grundtone Studio',
      text: [
        'Du har anmodet om at ændre din e-mailadresse til:',
        newEmail,
        '',
        'Bekræft ændringen ved at klikke på linket nedenfor:',
        '',
        url,
        '',
        'Var det ikke dig, så klik ikke på linket. Nogen kan være logget ind som dig: vælg en ny adgangskode.',
      ].join('\n'),
      html: `
        <p>Du har anmodet om at ændre din e-mailadresse til <strong>${esc(newEmail)}</strong>.</p>
        <p>Bekræft ændringen ved at klikke på linket nedenfor:</p>
        <p><a href="${esc(url)}">Bekræft e-mailskift</a></p>
        <p>Var det ikke dig, så klik ikke på linket. Nogen kan være logget ind som dig: vælg en ny adgangskode.</p>
      `,
    }
  }
  return {
    subject: 'Confirm your Grundtone Studio email change',
    text: [
      'You requested to change your email address to:',
      newEmail,
      '',
      'Confirm the change by clicking the link below:',
      '',
      url,
      '',
      `If it was not you, do not use the link. Someone may be signed in as you: choose a new password.`,
    ].join('\n'),
    html: `
      <p>You requested to change your email address to <strong>${esc(newEmail)}</strong>.</p>
      <p>Confirm the change by clicking the link below:</p>
      <p><a href="${esc(url)}">Confirm email change</a></p>
      <p>If it was not you, do not use the link. Someone may be signed in as you: choose a new password.</p>
    `,
  }
}

export interface DeleteAccountVerificationArgs {
  url: string
  name?: string
}

export function deleteAccountVerificationEmail(
  args: DeleteAccountVerificationArgs,
  locale: Locale = DEFAULT_LOCALE,
): RenderedEmail {
  const { url, name } = args
  const greetingDa = name ? `Hej ${name},` : 'Hej,'
  const greetingEn = name ? `Hi ${name},` : 'Hi,'
  if (locale === 'da') {
    return {
      subject: 'Bekræft sletning af din Grundtone Studio-konto',
      text: [
        greetingDa,
        '',
        'Du har anmodet om at slette din konto. Bekræft ved at klikke på linket nedenfor:',
        '',
        url,
        '',
        'Linket udløber om 1 time. Hvis du ikke har anmodet om dette, kan du ignorere e-mailen.',
      ].join('\n'),
      html: `
        <p>${esc(greetingDa)}</p>
        <p>Du har anmodet om at slette din konto. Bekræft ved at klikke på linket nedenfor:</p>
        <p><a href="${esc(url)}">Bekræft kontosletning</a></p>
        <p>Linket udløber om 1 time. Hvis du ikke har anmodet om dette, kan du ignorere e-mailen.</p>
      `,
    }
  }
  return {
    subject: 'Confirm deletion of your Grundtone Studio account',
    text: [
      greetingEn,
      '',
      'You requested to delete your account. Confirm by clicking the link below:',
      '',
      url,
      '',
      `The link expires in 1 hour. If you didn't request this, ignore this email.`,
    ].join('\n'),
    html: `
      <p>${esc(greetingEn)}</p>
      <p>You requested to delete your account. Confirm by clicking the link below:</p>
      <p><a href="${esc(url)}">Confirm account deletion</a></p>
      <p>The link expires in 1 hour. If you didn't request this, ignore this email.</p>
    `,
  }
}

export function projectInviteEmail(
  args: ProjectInviteArgs,
  locale: Locale = DEFAULT_LOCALE,
): RenderedEmail {
  const { acceptUrl, projectName, orgName, role, expiresInDays } = args
  const roleLabel = PROJECT_ROLE_LABEL[locale][role]
  if (locale === 'da') {
    return {
      subject: `Invitation til projektet ${projectName} (${orgName})`,
      text: [
        `Du er inviteret til projektet "${projectName}" i ${orgName} som ${roleLabel}.`,
        '',
        'Accepter invitationen:',
        acceptUrl,
        '',
        `Linket udløber om ${expiresInDays} dage. Hvis du ikke forventede dette, kan du ignorere e-mailen.`,
      ].join('\n'),
      html: `
        <p>Du er inviteret til projektet <strong>${esc(projectName)}</strong> i ${esc(orgName)} som <code>${esc(roleLabel)}</code>.</p>
        <p><a href="${esc(acceptUrl)}">Accepter invitationen</a></p>
        <p>Linket udløber om ${expiresInDays} dage. Hvis du ikke forventede dette, kan du ignorere e-mailen.</p>
      `,
    }
  }
  return {
    subject: `Invitation to ${projectName} (${orgName}) on Grundtone Studio`,
    text: [
      `You've been invited to the project "${projectName}" in ${orgName} as ${roleLabel}.`,
      '',
      'Accept the invitation:',
      acceptUrl,
      '',
      `Link expires in ${expiresInDays} days. If you didn't expect this, ignore this email.`,
    ].join('\n'),
    html: `
      <p>You've been invited to the project <strong>${esc(projectName)}</strong> in ${esc(orgName)} as <code>${esc(roleLabel)}</code>.</p>
      <p><a href="${esc(acceptUrl)}">Accept the invitation</a></p>
      <p>Link expires in ${expiresInDays} days. If you didn't expect this, ignore this email.</p>
    `,
  }
}
