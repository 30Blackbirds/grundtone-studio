import { getRequestHeader, type H3Event } from 'h3'
import type { Role } from '../../utils/roles'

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
        'Åbn linket for at logge ind:',
        url,
        'Linket virker én gang og udløber om 10 minutter. Var det ikke dig, kan du ignorere e-mailen.',
      )
    : linkEmail(
        'Sign in to Grundtone Studio',
        'Open the link to sign in:',
        url,
        "The link works once and expires in 10 minutes. If it wasn't you, ignore this email.",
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
  { acceptUrl, orgName, inviterDisplay }: OrgInviteArgs,
  locale: Locale = DEFAULT_LOCALE,
): RenderedEmail {
  return locale === 'da'
    ? linkEmail(
        `Du er inviteret til ${orgName} i Grundtone Studio`,
        `${inviterDisplay} har inviteret dig til teamet ${orgName} i Grundtone Studio. Åbn linket for at svare:`,
        acceptUrl,
        'Kender du ikke teamet, kan du ignorere e-mailen.',
      )
    : linkEmail(
        `You are invited to ${orgName} in Grundtone Studio`,
        `${inviterDisplay} has invited you to the team ${orgName} in Grundtone Studio. Open the link to answer:`,
        acceptUrl,
        'If you do not know the team, ignore this email.',
      )
}

/** To the person a team is handed over to. */
export function newOwnerEmail(
  { url, orgName }: { url: string; orgName: string },
  locale: Locale = DEFAULT_LOCALE,
): RenderedEmail {
  return locale === 'da'
    ? linkEmail(
        `Du ejer nu ${orgName} i Grundtone Studio`,
        `${orgName} er givet videre til dig i Grundtone Studio. Du bestemmer nu, hvem der er i teamet, og hvad der er live. Åbn teamet her:`,
        url,
        'Kender du ikke teamet, så skriv til den, der passer jeres Studio.',
      )
    : linkEmail(
        `You now own ${orgName} in Grundtone Studio`,
        `${orgName} has been handed over to you in Grundtone Studio. You now decide who is in the team and what is live. Open the team here:`,
        url,
        'If you do not know the team, write to whoever looks after your Studio.',
      )
}

export interface ProjectInviteArgs {
  acceptUrl: string
  projectName: string
  orgName: string
  role: Role
  expiresInDays: number
}

// The same names as on the pages (members.roles.*).
const PROJECT_ROLE_LABEL: Record<Locale, Record<ProjectInviteArgs['role'], string>> = {
  da: { viewer: 'Læser', editor: 'Redaktør', owner: 'Ejer' },
  en: { viewer: 'Viewer', editor: 'Editor', owner: 'Owner' },
}

export function projectInviteEmail(
  { acceptUrl, projectName, orgName, role, expiresInDays }: ProjectInviteArgs,
  locale: Locale = DEFAULT_LOCALE,
): RenderedEmail {
  const roleLabel = PROJECT_ROLE_LABEL[locale][role]
  return locale === 'da'
    ? linkEmail(
        `Du er inviteret til ${projectName} i Grundtone Studio`,
        `${orgName} har inviteret dig til brandet ${projectName} i Grundtone Studio. Din rolle: ${roleLabel}. Åbn linket for at svare:`,
        acceptUrl,
        `Linket udløber om ${expiresInDays} dage. Kender du ikke teamet, kan du ignorere e-mailen.`,
      )
    : linkEmail(
        `You are invited to ${projectName} in Grundtone Studio`,
        `${orgName} has invited you to the brand ${projectName} in Grundtone Studio. Your role: ${roleLabel}. Open the link to answer:`,
        acceptUrl,
        `The link expires in ${expiresInDays} days. If you do not know the team, ignore this email.`,
      )
}

export function resetPasswordEmail(
  { url }: MagicLinkArgs,
  locale: Locale = DEFAULT_LOCALE,
): RenderedEmail {
  return locale === 'da'
    ? linkEmail(
        'Vælg en ny adgangskode til Grundtone Studio',
        'Du har bedt om at vælge en ny adgangskode. Åbn linket for at gøre det:',
        url,
        'Linket virker én gang og udløber om 1 time. Var det ikke dig, kan du ignorere e-mailen. Din adgangskode er ikke ændret.',
      )
    : linkEmail(
        'Choose a new password for Grundtone Studio',
        'You asked to choose a new password. Open the link to do it:',
        url,
        "The link works once and expires in 1 hour. If it wasn't you, ignore this email. Your password has not changed.",
      )
}

export interface ChangeEmailConfirmationArgs {
  url: string
  newEmail: string
}

/** To the current address. Unlike the others, ignoring it is not enough when it was someone else. */
export function changeEmailConfirmationEmail(
  { url, newEmail }: ChangeEmailConfirmationArgs,
  locale: Locale = DEFAULT_LOCALE,
): RenderedEmail {
  return locale === 'da'
    ? linkEmail(
        'Bekræft din nye e-mailadresse i Grundtone Studio',
        `Din konto skal bruge adressen ${newEmail} i stedet for denne. Åbn linket for at bekræfte:`,
        url,
        'Var det ikke dig, så åbn ikke linket. Nogen kan være logget ind som dig: vælg en ny adgangskode.',
      )
    : linkEmail(
        'Confirm your new email address in Grundtone Studio',
        `Your account is to use the address ${newEmail} instead of this one. Open the link to confirm:`,
        url,
        'If it was not you, do not open the link. Someone may be signed in as you: choose a new password.',
      )
}
