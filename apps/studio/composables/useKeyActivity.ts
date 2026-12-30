export interface KeyActivity {
  lastUsedAt: string | null
  domain: string | null
  refused: boolean
}

export const CHECK_EVERY_MS = 3000

/**
 * The latest call with a key, asked for again and again while the page is in
 * view. `failing` is true while it cannot be read; it keeps trying. `onGone` is
 * called when the key is not there any more.
 */
export function useKeyActivity(
  projectId: string,
  keyId: Ref<string | null>,
  onGone: () => unknown,
) {
  const activity = ref<KeyActivity | null>(null)
  const failing = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  // Only the newest question counts: an answer about another key can be late.
  let newest = 0

  async function check() {
    clearTimeout(timer)
    const mine = ++newest
    const id = keyId.value
    if (!id) return
    if (!document.hidden) {
      try {
        const answer = await $fetch<KeyActivity>(
          `/api/projects/${projectId}/api-keys/${id}/activity`,
          { retry: 0, timeout: 8000 },
        )
        if (mine !== newest) return
        activity.value = answer
        failing.value = false
      } catch (err) {
        if (mine !== newest) return
        if ((err as { statusCode?: number }).statusCode === 404) await onGone()
        else failing.value = true
        if (mine !== newest) return
      }
    }
    timer = setTimeout(check, CHECK_EVERY_MS)
  }

  watch(keyId, () => {
    activity.value = null
    failing.value = false
    void check()
  })
  onMounted(() => {
    void check()
    document.addEventListener('visibilitychange', check)
  })
  onBeforeUnmount(() => {
    newest++
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', check)
  })

  return { activity, failing }
}
