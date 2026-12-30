<script setup lang="ts">
  import { MAX_ASSET_BYTES } from '~~/lib/limits'

  // One file for a brand. The library's field lists what was chosen; here a file
  // is stored at once and shown where it belongs, so the field starts over.
  defineProps<{ label: string; accept: string; help: string; error: string | null }>()
  const emit = defineEmits<{ file: [file: File]; tooLarge: [] }>()

  const { t, locale } = useI18n()
  const round = ref(0)

  function take(files: File[]) {
    if (!files[0]) return
    round.value++
    emit('file', files[0])
  }
</script>

<template>
  <GTFileUpload
    :key="round"
    :label="label"
    :accept="accept"
    :max-size="MAX_ASSET_BYTES"
    :locale="locale"
    :help-text="help"
    :error-text="error ?? undefined"
    :drop-text="t('upload.drop')"
    :browse-text="t('upload.browse')"
    :max-size-label="(size) => t('upload.max', { size })"
    @change="take"
    @error="emit('tooLarge')"
  />
</template>
