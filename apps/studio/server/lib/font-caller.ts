/**
 * Who asks for a font file, as far as a browser tells. This is not a security
 * control, since anyone can write these headers. It keeps delivery within what
 * the customer confirmed when uploading: fonts for visitors of their sites, and
 * not for any program that knows the address (SIK-011).
 *
 * The specification says that fonts are fetched with CORS, so that `Origin` is
 * always there. Safari does not do it (measured in WebKit 27.2, 2027-01-01): it
 * sends `Sec-Fetch-Dest: font` and a `Referer`. That is the page, or in newer
 * WebKit the stylesheet, which is at our own address and says nothing of the page.
 */
export function fontCaller(
  headers: { origin?: string; referer?: string; fetchDest?: string },
  ownHost: string,
): { browser: boolean; site?: string } {
  if (headers.origin) return { browser: true, site: headers.origin }
  if (headers.fetchDest !== 'font') return { browser: false }
  const page = headers.referer && URL.canParse(headers.referer) ? new URL(headers.referer) : null
  return { browser: true, site: page && page.host !== ownHost ? page.origin : undefined }
}
