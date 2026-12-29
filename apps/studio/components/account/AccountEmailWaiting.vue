<script setup lang="ts">
  // A change of address that waits for a press in one of two mailboxes
  // (Studio's own accounts). Nothing has changed yet.
  const props = defineProps<{
    email: string
    newEmail: string
    waitingFor: 'current' | 'new'
  }>()
  const emit = defineEmits<{ cancelled: [] }>()

  const { t } = useI18n()
  const pending = ref(false)
  const error = ref<string | null>(null)
  const sentTo = computed(() => (props.waitingFor === 'new' ? props.newEmail : props.email))

  async function cancel() {
    pending.value = true
    error.value = null
    try {
      await $fetch('/api/account/email-change', { method: 'DELETE' })
      emit('cancelled')
    } catch {
      error.value = t('account.email.cancelError')
    } finally {
      pending.value = false
    }
  }
</script>

<template>
  <div class="flex flex-col gap-4">
    <GTAlert variant="info" :heading="t('account.email.waitingHeading', { newEmail })">
      <p class="m-0">{{ t(`account.email.waitingFor.${waitingFor}`, { sentTo }) }}</p>
      <p class="mb-0">{{ t('account.email.waitingUntil', { email }) }}</p>
    </GTAlert>
    <GTAlert v-if="error" variant="error" :heading="error" />
    <div class="flex justify-end">
      <GTButton variant="secondary" :loading="pending" @click="cancel">
        {{ t('account.email.cancel') }}
      </GTButton>
    </div>
  </div>
</template>
