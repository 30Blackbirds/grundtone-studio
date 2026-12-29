/** Whether people can sign in with a company account, from the public /api/features (shared key, fetched once). */
export function useCompanySignIn() {
  const { data } = useFetch<{ companySignIn?: boolean }>('/api/features', { key: 'features' })
  return computed(() => data.value?.companySignIn ?? false)
}
