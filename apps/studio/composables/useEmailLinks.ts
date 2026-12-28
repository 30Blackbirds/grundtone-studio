/** Whether people can sign in or choose a new password by e-mail, from the public /api/features (shared key, fetched once). */
export function useEmailLinks() {
  const { data } = useFetch<{ emailLinks?: boolean }>('/api/features', { key: 'features' })
  return computed(() => data.value?.emailLinks ?? true)
}
