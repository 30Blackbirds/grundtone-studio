<script setup lang="ts">
  // A key that was just made. It cannot be shown again, so closing it uncopied
  // asks once.
  defineProps<{ plaintext: string }>()
  const emit = defineEmits<{ close: [] }>()
  const { t } = useI18n()

  const copied = ref(false)
  const asking = ref(false)

  function close() {
    if (copied.value) emit('close')
    else asking.value = true
  }
</script>

<template>
  <GTAlert variant="warning" :heading="t('apiKeys.shownOnce')">
    <div class="flex flex-col gap-4">
      <GTCopyBox
        :value="plaintext"
        :hint="t('apiKeys.shownOnceBody')"
        :copy-text="t('apiKeys.copy')"
        :copied-text="t('apiKeys.copied')"
        :failed-text="t('apiKeys.copyFailed')"
        :failed-hint="t('apiKeys.copyFailedHint')"
        @copied="copied = true"
      />
      <slot />
      <div>
        <GTButton variant="secondary" @click="close">{{ t('apiKeys.dismiss') }}</GTButton>
      </div>
    </div>
    <GTConfirmDialog
      :open="asking"
      :title="t('apiKeys.closeUncopiedTitle')"
      :message="t('apiKeys.closeUncopiedBody')"
      :confirm-label="t('apiKeys.closeUncopied')"
      :cancel-label="t('apiKeys.keepOpen')"
      :close-label="t('app.close')"
      @confirm="emit('close')"
      @update:open="asking = $event"
    />
  </GTAlert>
</template>
