<script setup lang="ts">
  import type { CountingSource } from '~~/server/lib/cdn-counts'

  // Where the files come from, and the button that clears the CDN.
  const props = defineProps<{
    orgId: string
    counting: CountingSource
    /** Of the calls for files in the period; null when there are none. */
    answered: number | null
    clearedAt: string | null
    canClear: boolean
  }>()
  const emit = defineEmits<{ cleared: [] }>()

  const { t, locale } = useI18n()
  const toast = useToast()
  const address = useCdnBase()
  const origin = useRequestURL().origin
  // An address of its own can be a CDN that Studio has no way to see or clear.
  const elsewhere = computed(() => !props.counting.cdn && address.value !== origin)

  // Read from the activity log, which is kept for 12 months: "never" would say too much.
  const facts = computed(() => [
    { key: 'address', value: address.value.replace(/^https?:\/\//, '') },
    ...(props.counting.cdnReadUntil && props.answered !== null
      ? [{ key: 'answered', value: t('usage.cdn.ofCalls', { percent: props.answered }) }]
      : []),
    {
      key: 'cleared',
      value: props.clearedAt
        ? absoluteDate(new Date(props.clearedAt), locale.value)
        : t('usage.cdn.notInLog'),
    },
  ])

  const clearing = ref(false)
  async function clear() {
    clearing.value = true
    try {
      await $fetch(`/api/orgs/${props.orgId}/cdn/clear`, { method: 'POST' })
      toast.success(t('usage.cdn.done'))
      emit('cleared')
    } catch (err) {
      const { statusCode } = err as { statusCode?: number }
      // Anything else means that no clearing was started.
      const said = { 429: 'tooSoon', 502: 'failed' }[statusCode ?? 0] ?? 'notStarted'
      toast.error(t(`usage.cdn.${said}`))
    } finally {
      clearing.value = false
    }
  }
</script>

<template>
  <section>
    <h2 class="mt-0">{{ t('usage.cdn.title') }}</h2>
    <template v-if="counting.cdn">
      <dl class="usage-facts mb-4">
        <div v-for="fact in facts" :key="fact.key">
          <dt>{{ t(`usage.cdn.${fact.key}`) }}</dt>
          <dd class="usage-text">{{ fact.value }}</dd>
        </div>
      </dl>
      <p>{{ t('usage.cdn.byItself') }}</p>
      <GTButton v-if="canClear" variant="secondary" :loading="clearing" @click="clear">
        {{ t('usage.cdn.clear') }}
      </GTButton>
    </template>
    <p v-else-if="elsewhere" class="m-0">
      {{ t('usage.cdn.elsewhere', { address: address.replace(/^https?:\/\//, '') }) }}
    </p>
    <p v-else class="m-0">{{ t('usage.cdn.none') }}</p>
  </section>
</template>
