export interface ApiKeyRow {
  id: string
  name: string | null
  keyPrefix: string
  keyType: 'publishable' | 'secret'
  environment: 'live' | 'test'
  allowedOrigins: string[]
  rateLimit: number
  lastUsedAt: string | null
  revokedAt: string | null
  createdAt: string
}

/** What making a key answers: the only time the whole key is there. */
export interface NewApiKey {
  id: string
  keyType: 'publishable' | 'secret'
  plaintext: string
}

/** The keys of a brand that this person may handle, newest first. */
export async function useApiKeys(projectId: string) {
  const { data: keys, refresh } = await useAsyncData<ApiKeyRow[]>(
    () => `api-keys-${projectId}`,
    () =>
      $fetch<ApiKeyRow[]>(`/api/projects/${projectId}/api-keys`, {
        headers: useRequestHeaders(['cookie']),
      }),
    { default: () => [] },
  )
  return { keys, refresh }
}
