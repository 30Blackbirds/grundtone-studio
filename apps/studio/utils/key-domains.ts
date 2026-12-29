// The domains a browser key works on. The CDN compares them with the host a
// browser sends, so an address pasted from the address bar is cut to its host
// here, and what can never match is named instead of saved.

export const MAX_KEY_DOMAINS = 20

function hostOf(text: string): string | null {
  const wildcard = text.startsWith('*.')
  const rest = wildcard ? text.slice(2) : text
  if (rest.includes('*')) return null
  try {
    const url = new URL(/^https?:\/\//i.test(rest) ? rest : `https://${rest}`)
    if (url.pathname !== '/' || url.search || url.hash || url.username) return null
    return wildcard ? `*.${url.host}` : url.host
  } catch {
    return null
  }
}

export function parseKeyDomains(text: string): { domains: string[]; wrong: string[] } {
  const domains = new Set<string>()
  const wrong: string[] = []
  for (const entry of text.split(/[\s,]+/).filter(Boolean)) {
    const host = hostOf(entry)
    if (host) domains.add(host)
    else wrong.push(entry)
  }
  return { domains: [...domains], wrong }
}
