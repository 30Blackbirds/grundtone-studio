// Verify-tillids-flowet (/verify → BFF → /verify/done). Kontrakt låst med
// [auth]: mail-linket lander på /verify?token&callbackURL, siden navigerer
// browseren til BFF'ens GET /api/auth/verify-email (session-cookie sættes
// first-party via auth-proxyen), og auth redirecter til callbackURL'en vi
// giver den — altid /verify/done, med ?error=<enum> ved fejl og uden param
// ved succes ("allerede bekræftet" er også ren succes, ingen egen kode).

/** Udtømmende fejl-enum fra auths verify-endpoint (source-verificeret af [designer]+[auth]). */
export const VERIFY_ERROR_STATES = {
  TOKEN_EXPIRED: 'expired',
  INVALID_TOKEN: 'invalid',
  USER_NOT_FOUND: 'userGone',
  INVALID_USER: 'wrongUser',
  // Studio itself could not answer; the link still works.
  FAILED: 'failed',
} as const

export type VerifyDoneState =
  (typeof VERIFY_ERROR_STATES)[keyof typeof VERIFY_ERROR_STATES] | 'success'

/**
 * Mapper /verify/done's ?error-param til UI-state. Intet param = succes;
 * ukendte koder behandles som ugyldigt link (defensivt — enum'et er låst,
 * men et fremmed param må aldrig vise succes-UI).
 */
export function verifyDoneState(error: unknown): VerifyDoneState {
  if (error == null || error === '') return 'success'
  if (typeof error !== 'string') return 'invalid'
  return VERIFY_ERROR_STATES[error as keyof typeof VERIFY_ERROR_STATES] ?? 'invalid'
}

/**
 * Open-redirect-værn for callbackURL fra mail-linket (trust boundary):
 * kun app-relative stier — leading '/', ikke '//' (protokol-relativ) og
 * ikke '/\' (backslash-varianten browsere normaliserer til '//').
 */
export function isSafeRelativePath(path: unknown): path is string {
  if (typeof path !== 'string') return false
  if (!path.startsWith('/')) return false
  if (path.startsWith('//') || path.startsWith('/\\')) return false
  // A browser drops tabs and line breaks, so '/<tab>/host' becomes '//host'.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(path)) return false
  return true
}

/**
 * sessionStorage-stash sat af /verify og læst af /verify/done. Token'et
 * genbruges KUN til retry efter log-ud (INVALID_USER-kanten); email driver
 * "send nyt link"; next = valideret mål for "Fortsæt til Studio".
 */
export const VERIFY_STASH_KEY = 'gt-verify-flow'

export interface VerifyStash {
  /** The link belongs to one of Studio's own accounts (AUTH_MODE=local). */
  own?: boolean
  token?: string
  email?: string
  next?: string
}

export function readVerifyStash(storage: Pick<Storage, 'getItem'>): VerifyStash {
  try {
    const raw = storage.getItem(VERIFY_STASH_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return {}
    const { own, token, email, next } = parsed as Record<string, unknown>
    return {
      own: own === true || undefined,
      token: typeof token === 'string' ? token : undefined,
      email: typeof email === 'string' ? email : undefined,
      next: isSafeRelativePath(next) ? next : undefined,
    }
  } catch {
    return {}
  }
}

/** URL'en /verify sender browseren til — fuld navigation, så Set-Cookie + redirect sker nativt. */
export function verifyApiUrl(token: string): string {
  return `/api/auth/verify-email?token=${encodeURIComponent(token)}&callbackURL=${encodeURIComponent('/verify/done')}`
}

export interface LinkFragment {
  token?: string
  email?: string
  next?: string
}

/**
 * What a link to one of Studio's own accounts carries in its fragment
 * (server/lib/own-accounts/links.ts). The fragment is taken off the address, so
 * the link is not left in the history or copied along with it.
 */
export function readLinkFragment(win: Window = window): LinkFragment {
  const params = new URLSearchParams(win.location.hash.slice(1))
  if (params.has('token')) {
    const path = win.location.pathname + win.location.search
    // The router keeps the address in its state, and writes it back to the
    // history when the person goes on to another page.
    const state = win.history.state as { current?: string } | null
    win.history.replaceState(state?.current ? { ...state, current: path } : state, '', path)
  }
  const next = params.get('next')
  return {
    token: params.get('token') ?? undefined,
    email: params.get('email') ?? undefined,
    next: isSafeRelativePath(next) ? next : undefined,
  }
}

const OWN_ERROR_STATES: Record<string, string> = {
  link_expired: 'TOKEN_EXPIRED',
  link_invalid: 'INVALID_TOKEN',
  link_wrong_account: 'INVALID_USER',
}

/** Where to go after confirming an own account: the same result page as other links use. */
export function ownVerifyResult(error: unknown): string {
  if (!error) return '/verify/done'
  const code = (error as { data?: { code?: string } }).data?.code ?? ''
  return `/verify/done?error=${OWN_ERROR_STATES[code] ?? 'FAILED'}`
}
