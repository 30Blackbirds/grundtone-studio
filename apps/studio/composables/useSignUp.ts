import { isSafeRelativePath } from '~~/lib/verify-flow'
import { maySignUp, type SignUp } from '~~/lib/sign-up'

/** Whether the visitor can make an account, and the page to carry on to afterwards. */
export function useSignUp(goingTo?: string) {
  const { data } = useFetch<{ signUp?: SignUp }>('/api/features', { key: 'features' })
  const route = useRoute()
  const next = computed(() => {
    const path = goingTo ?? route.query.redirect
    return isSafeRelativePath(path) ? path : undefined
  })
  const signUp = computed<SignUp>(() => data.value?.signUp ?? 'open')
  return {
    signUp,
    next,
    allowed: computed(() => maySignUp(signUp.value, next.value)),
    /** To `/login` or `/signup`, without losing where the visitor was going. */
    linkTo: (path: string) => (next.value ? { path, query: { redirect: next.value } } : path),
  }
}
