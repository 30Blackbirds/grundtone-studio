// Why a company sign-in did not go through, as the sign-in page tells it
// (`/login?company=<code>`). The texts are `auth.oidc.errors.<code>`.
export const COMPANY_FAILURES = ['not_allowed', 'cancelled', 'expired', 'unavailable'] as const

export type CompanyFailure = (typeof COMPANY_FAILURES)[number]

export const companyFailure = (raw: unknown): CompanyFailure | null =>
  COMPANY_FAILURES.find((known) => known === raw) ?? null
