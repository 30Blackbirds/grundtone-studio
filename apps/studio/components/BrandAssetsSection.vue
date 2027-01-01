<script setup lang="ts">
  // The pictures and fonts of the theme. They are part of the same draft as the
  // colours, so they are saved and published with them.
  import { MAX_FONT_FILES_TOTAL } from '~~/lib/limits'
  import type { FontSlot, Tokens } from '~~/server/lib/tokens'
  import { PICTURES } from '~~/utils/brand-files'
  import { FONT_SLOTS, type FontSlotKey } from '@grundtone-studio/brand-fonts'

  defineProps<{ projectId: string; brandName: string; part: 'logo' | 'fonts' }>()
  const tokens = defineModel<Tokens>({ required: true })

  const { t } = useI18n()

  const slots = computed(() => tokens.value.typography?.slots ?? {})
  function setSlot(key: FontSlotKey, slot: FontSlot | null) {
    const { [key]: _old, ...others } = slots.value
    const next = slot ? { ...others, [key]: slot } : others
    const { slots: _all, ...rest } = tokens.value.typography ?? {}
    tokens.value = {
      ...tokens.value,
      typography: Object.keys(next).length > 0 ? { ...rest, slots: next } : rest,
    }
  }

  /** Each weight is a file that apps load, also when it comes from the library. */
  const usedFiles = computed(() =>
    Object.values(slots.value).reduce((sum, slot) => sum + (slot?.weights.length ?? 0), 0),
  )
</script>

<template>
  <div>
    <div v-show="part === 'logo'" class="flex flex-col gap-8">
      <PictureField
        v-for="kind in PICTURES"
        :key="kind"
        v-model="tokens"
        :kind="kind"
        :project-id="projectId"
        :brand-name="brandName"
      />
    </div>

    <div v-show="part === 'fonts'" class="flex flex-col gap-8">
      <p class="m-0 text-secondary">
        {{ t('brandAssets.budgetCounter', { used: usedFiles, max: MAX_FONT_FILES_TOTAL }) }}
      </p>
      <FontSlotEditor
        v-for="key in FONT_SLOTS"
        :key="key"
        :model-value="slots[key] ?? null"
        :slot-key="key"
        :project-id="projectId"
        :remaining-budget="MAX_FONT_FILES_TOTAL - usedFiles"
        @update:model-value="setSlot(key, $event)"
      />
    </div>
  </div>
</template>
