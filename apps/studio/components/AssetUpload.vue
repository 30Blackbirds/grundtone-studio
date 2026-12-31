<script setup lang="ts">
  import { MAX_ASSET_BYTES } from '~~/lib/limits'

  // Files for a brand. The library's field lists what was chosen; here a file is
  // stored at once and shown where it belongs, so the field starts over.
  withDefaults(
    defineProps<{
      label: string
      accept: string
      help: string
      error: string | null
      multiple?: boolean
      maxSize?: number
    }>(),
    { maxSize: MAX_ASSET_BYTES },
  )
  const emit = defineEmits<{ files: [files: File[], tooLarge: string[]] }>()

  const { t, locale } = useI18n()
  const round = ref(0)

  // The field tells of each file that is too large on its own, and then of the
  // rest. One choice is one event here, so no message replaces another.
  let tooLarge: string[] = []
  let taken: File[] = []
  let waiting = false
  function report() {
    if (waiting) return
    waiting = true
    void nextTick(() => {
      const choice = [taken, tooLarge] as const
      taken = []
      tooLarge = []
      waiting = false
      round.value++
      emit('files', ...choice)
    })
  }
  function take(files: File[]) {
    if (files.length === 0) return
    taken = files
    report()
  }
  function refuse(name: string) {
    tooLarge.push(name)
    report()
  }
</script>

<template>
  <GTFileUpload
    :key="round"
    :label="label"
    :accept="accept"
    :multiple="multiple"
    :too-large-message="(name) => name"
    :max-size="maxSize"
    :locale="locale"
    :help-text="help"
    :error-text="error ?? undefined"
    :drop-text="t(multiple ? 'upload.dropMany' : 'upload.drop')"
    :browse-text="t(multiple ? 'upload.browseMany' : 'upload.browse')"
    :max-size-label="(size) => t('upload.max', { size })"
    @change="take"
    @error="refuse"
  />
</template>
