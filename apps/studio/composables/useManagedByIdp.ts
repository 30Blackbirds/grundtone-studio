import { useSession } from '~~/lib/auth-client'

/**
 * Whether the signed-in person's name, address and password belong to an
 * identity provider. With both ways to sign in it depends on the person, so it
 * is undefined until the session is known.
 */
export function useManagedByIdp() {
  const authMode = useAuthMode()
  const session = useSession()
  return computed<boolean | undefined>(() => {
    if (authMode.value !== 'local') return authMode.value === 'oidc'
    const user = session.value.data?.user as { companyAccount?: boolean } | undefined
    return user ? user.companyAccount === true : undefined
  })
}
