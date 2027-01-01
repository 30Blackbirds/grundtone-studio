// Codes the API answers with that say what the person can do about it. The texts
// are `errors.<code>`. The server's own words are English and for the log.
const KNOWN = [
  'slug_taken',
  'name_taken',
  'last_owner',
  'org_not_empty',
  'org_role_rule',
  'too_many_invitations',
  'already_joined',
  'no_reach',
  'version_files_missing',
  'draft_files_missing',
  'contrast_not_acknowledged',
  'no_draft',
  'wrong_name',
  'copy_failed',
  'client_name_taken',
  'client_gone',
  'client_not_empty',
] as const

/** The text for a failed call: a thrown `$fetch` error, or the `error` of lib/org-writes.ts. */
export function serverErrorText(
  t: (key: string) => string,
  error: unknown,
  fallback: string,
): string {
  const e = error as { code?: string; data?: { data?: { code?: string } } } | null
  const code = e?.data?.data?.code ?? e?.code
  const known = KNOWN.find((k) => k === code)
  return t(known ? `errors.${known}` : fallback)
}
