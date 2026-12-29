<script setup lang="ts">
  interface Session {
    id: string
    current: boolean
    userAgent: string | null
    createdAt: string
    lastSeenAt: string
  }

  const { t, locale } = useI18n()
  const toast = useToast()

  const sessions = ref<Session[]>([])
  const loading = ref(true)
  const error = ref<string | null>(null)
  const ending = ref<string | null>(null)
  const confirmOthers = ref(false)
  const endingOthers = ref(false)
  const now = ref(new Date())

  const others = computed(() => sessions.value.filter((s) => !s.current))

  async function load() {
    error.value = null
    try {
      const res = await $fetch<{ sessions: Session[] }>('/api/account/sessions')
      now.value = new Date()
      // This device first; the rest come newest first.
      sessions.value = res.sessions.sort((a, b) => Number(b.current) - Number(a.current))
    } catch {
      error.value = t('account.sessions.loadError')
    } finally {
      loading.value = false
    }
  }
  onMounted(load)

  async function end(id: string) {
    ending.value = id
    error.value = null
    try {
      await $fetch(`/api/account/sessions/${id}`, { method: 'DELETE' })
      toast.success(t('account.sessions.ended'))
      sessions.value = sessions.value.filter((s) => s.id !== id)
    } catch (err) {
      // It had ended by itself: what the person asked for is already so.
      if ((err as { statusCode?: number }).statusCode === 404)
        sessions.value = sessions.value.filter((s) => s.id !== id)
      else error.value = t('account.sessions.endError')
    } finally {
      ending.value = null
    }
  }

  async function endOthers() {
    endingOthers.value = true
    error.value = null
    try {
      await $fetch('/api/account/sessions', { method: 'DELETE' })
      toast.success(t('account.sessions.othersEnded'))
      sessions.value = sessions.value.filter((s) => s.current)
    } catch {
      error.value = t('account.sessions.endError')
    } finally {
      endingOthers.value = false
      confirmOthers.value = false
    }
  }

  const nameOf = (s: Session) => browserLabel(s.userAgent) ?? t('account.sessions.unknownBrowser')
  const when = (iso: string) => relativeTime(new Date(iso), now.value, locale.value)
</script>

<template>
  <div class="flex flex-col gap-4">
    <p class="text-tertiary m-0">{{ t('account.sessions.help') }}</p>
    <GTAlert v-if="error" variant="error" :heading="error" />
    <ul v-if="sessions.length" class="list-reset flex flex-col gap-2">
      <li
        v-for="s in sessions"
        :key="s.id"
        class="card-row flex items-center justify-between gap-4 p-4 bg-surface-raised border rounded-lg"
      >
        <div>
          <strong>{{ nameOf(s) }}</strong>
          <p class="text-tertiary text-sm m-0">
            {{
              t('account.sessions.times', { started: when(s.createdAt), used: when(s.lastSeenAt) })
            }}
          </p>
        </div>
        <GTBadge v-if="s.current" variant="success">{{ t('account.sessions.current') }}</GTBadge>
        <GTButton
          v-else
          variant="outlined"
          size="sm"
          :loading="ending === s.id"
          :aria-label="t('account.sessions.endNamed', { name: nameOf(s) })"
          @click="end(s.id)"
        >
          {{ t('account.sessions.end') }}
        </GTButton>
      </li>
    </ul>
    <p v-if="!loading && !error && !others.length" class="text-tertiary m-0">
      {{ t('account.sessions.onlyHere') }}
    </p>
    <div v-if="others.length" class="flex justify-end">
      <GTButton variant="secondary" @click="confirmOthers = true">
        {{ t('account.sessions.endOthers') }}
      </GTButton>
    </div>

    <GTConfirmDialog
      :open="confirmOthers"
      :title="t('account.sessions.endOthers')"
      :message="t('account.sessions.endOthersConfirm')"
      :confirm-label="t('account.sessions.endOthers')"
      :cancel-label="t('app.cancel')"
      :close-label="t('app.close')"
      destructive
      :loading="endingOthers"
      @confirm="endOthers"
      @update:open="(v: boolean) => (confirmOthers = v)"
    />
  </div>
</template>
