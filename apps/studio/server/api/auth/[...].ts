import { createError, defineEventHandler, proxyRequest } from 'h3'
import { devAuthBypassEnabled } from '~~/server/lib/dev-auth-bypass'
import { DEV_AUTH_STUB_ROUTES, stubKeyFor, unstubbedGroup } from '~~/server/lib/dev-auth-stub'
import { ownsIdentity } from '~~/server/lib/oidc/config'
import { isOrgWriteAuthPath, ORG_WRITE_CREDENTIAL_HEADER } from '~~/server/lib/org-membership-input'

// BFF-proxy for central auth (domæne-arkitekturen: login = BFF).
//
// Studio (studio.grundtone.com) og central-auth (auth.30blackbirds.com) er FORSKELLIGE
// registrerbare domæner. Kalder browseren auth-origin direkte, er Better Auths
// session-cookie en third-party-cookie i studio-kontekst — SameSite=Lax afvises
// cross-site, og Safari/Firefox blokerer den uanset attributter. Login "lykkes"
// (200 + token) men sessionen gemmes aldrig.
//
// Denne route proxy'er derfor /api/auth/** server-side til auth-servicen, så
// Set-Cookie lander som FIRST-party cookie på studios eget domæne. Server-
// middlewaren (server/middleware/auth.ts) læser præcis den cookie og veksler
// den til JWT — resten af kæden er uændret.
//
// Klienten peges herpå via NUXT_PUBLIC_AUTH_URL (lib/auth-client.ts):
//   prod:  https://studio.grundtone.com  → baseURL = <studio-origin>/api/auth
//   lokal: direkte auth-URL (samme site på localhost — cookien virker der uden
//          proxy, og Tilt-opsætningen er uændret)
//
// h3's proxyRequest udelader indgående `Host` (getProxyRequestHeaders), så
// upstream ser Host = auth.30blackbirds.com fra target-URL'en — det matcher Caddy-
// vhosten. Origin/Cookie forwardes urørt; studio-origin er i auths
// TRUSTED_ORIGINS, så CSRF-checket består.
function authProxyTarget(): string | undefined {
  // Samme opløsning som server/middleware/auth.ts: intern adresse når sat
  // (container-net i Tilt), ellers den offentlige issuer. `||` (ikke `??`) så
  // en TOM env-værdi også falder tilbage til issueren.
  return process.env.AUTH_INTERNAL_URL || process.env.AUTH_ISSUER || undefined
}

export default defineEventHandler((event) => {
  // AUTH_MODE oidc or local: there is no auth service behind this path. The browser's
  // session and organisation reads are answered from Studio's own tables, and
  // nothing is proxied anywhere.
  if (ownsIdentity()) {
    return import('~~/server/lib/oidc/auth-compat').then((m) => m.answerAuthPath(event))
  }

  // 🔴 ORG MEMBERSHIP IS WRITTEN THROUGH STUDIO'S OWN ROUTES (server/api/orgs/**,
  // server/api/org-invitations/**), which record the role in studio too. This
  // proxy refuses those writes, so a stale page fails loudly instead of
  // changing auth behind studio's back. It closes only studio's door: a call
  // straight to auth is refused by auth's own check (ClickUp 1amk32fna12).
  if (isOrgWriteAuthPath(event.path)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Org membership is changed through studio, not this proxy',
      data: { code: 'use_studio_route' },
    })
  }
  // The proxy forwards request headers as they are (h3 getProxyRequestHeaders),
  // so a browser-sent copy of the org-write credential would reach auth. Studio
  // never attaches it here; strip any copy, on every path.
  const incoming = (event as { node?: { req?: { headers?: Record<string, unknown> } } }).node?.req
    ?.headers
  if (incoming) Reflect.deleteProperty(incoming, ORG_WRITE_CREDENTIAL_HEADER)

  // 🔴 THE LOCAL DESIGN-REVIEW BYPASS (dev-auth-bypass.ts) SHORT-CIRCUITS HERE,
  // before the proxy target is even resolved, because locally there is no auth
  // service to proxy to. Three gates, all checked in one place; see that file.
  if (devAuthBypassEnabled(event)) {
    const key = stubKeyFor(event.path)
    if (key in DEV_AUTH_STUB_ROUTES) return DEV_AUTH_STUB_ROUTES[key]
    // A path the stub does not know must NOT quietly become an empty 200: that
    // would render as a blank panel and be reported as a design defect.
    //
    // 🔴 AND A 501 NOBODY SEES IS A DEAD BUTTON, which is the same defect one
    // layer up. Measured 2026-09-20: 22 of the 28 auth paths studio calls land
    // here, 18 of them reachable by clicking — so silence here is not an edge
    // case, it is most of the app behind login. `data` carries the marker the
    // client keys on (lib/auth-client.ts) to say so on screen; it is a marker
    // only this branch can emit, so a real upstream 501 in production can never
    // be mistaken for one of these.
    throw createError({
      statusCode: 501,
      statusMessage: `dev auth bypass has no answer for ${key} — add it to DEV_AUTH_STUB_ROUTES`,
      data: { devAuthBypass: true, path: key, group: unstubbedGroup(key) },
    })
  }

  const target = authProxyTarget()
  if (!target) {
    throw createError({
      statusCode: 502,
      statusMessage: 'Auth proxy target not configured (AUTH_INTERNAL_URL/AUTH_ISSUER)',
    })
  }
  // event.path indeholder både /api/auth/... og query-strengen.
  //
  // redirect:'manual' er BÆRENDE, ikke en optimering. Uden den bruger
  // proxy-fetchen sin default ('follow') og følger auths 302 SERVER-SIDE —
  // og fordi Location er relativ, resolver den mod AUTH-origin i stedet for
  // studio-origin. Resultatet var at verify-flowet endte på auth-hostens
  // fallback-side ("KlangHaus identity", HTTP 200) frem for på /verify/done
  // (diagnosticeret af [auth] 2026-08-04 med A/B mod prod).
  //
  // To grunde til at 3xx SKAL videregives rått til browseren:
  //   1. Location er relativ → browseren resolver den mod studio-origin,
  //      hvilket er præcis den rute vi vil have (/verify/done?error=…).
  //   2. Session-cookien fra autoSignInAfterVerification sidder PÅ selve
  //      302-svaret. Følger vi redirecten server-side, forsvinder den, og
  //      brugeren ville blive verificeret men ikke logget ind.
  //
  // Open-redirect-risikoen er auths: den validerer callbackURL som relativ
  // (låst i verify-kontrakten), så vi videregiver kun destinationer den har
  // godkendt. h3's sendProxy kopierer status, Location og Set-Cookie som de
  // er — det eneste manglende var at fetchen ikke måtte spise redirecten.
  return proxyRequest(event, `${target}${event.path}`, {
    fetchOptions: { redirect: 'manual' },
  })
})
