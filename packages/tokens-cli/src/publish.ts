/** What `publish` sends. A field that was not given is not sent. */
export function publishBody(opts: { note?: string; acceptPoorContrast?: boolean }) {
  return {
    ...(opts.note ? { note: opts.note } : {}),
    ...(opts.acceptPoorContrast ? { acceptPoorContrast: true } : {}),
  }
}
