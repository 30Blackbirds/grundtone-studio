<script setup lang="ts">
  // Brand-assets-sektionen i Tokens-fanen (forlæg redesign-brand-assets.html,
  // to-slot-revisionen 2026-08-04). Bevidst en SEKTION og ikke egen fane:
  // assets publiceres MED farve-tokens i samme kladde/publicér-cyklus (sidens
  // header er den fælles linje). Font-delen er TO slots (Font 1/overskrift +
  // Font 2/brødtekst) med Allan-loftet "4 fontfiler i alt" på tværs af begge.
  import { MAX_FONT_FILES_TOTAL } from '~~/lib/limits'
  import type { FontSlot, Tokens } from '~~/server/lib/tokens'
  import { PICTURES } from '~~/utils/brand-files'

  defineProps<{ projectId: string; brandName: string; part: 'logo' | 'fonts' }>()
  const tokens = defineModel<Tokens>({ required: true })

  const { t } = useI18n()

  // ── Font-slots ──────────────────────────────────────────────────────────
  function slotModel(key: 'heading' | 'body') {
    return computed<FontSlot | null>({
      get: () => tokens.value.typography?.slots?.[key] ?? null,
      set: (slot) => {
        const prev = tokens.value.typography?.slots ?? {}
        const slots = Object.fromEntries(
          Object.entries({ ...prev, [key]: slot }).filter(([, v]) => v != null),
        ) as NonNullable<NonNullable<Tokens['typography']>['slots']>
        const { slots: _drop, ...restTypography } = tokens.value.typography ?? {}
        const typography =
          Object.keys(slots).length > 0 ? { ...restTypography, slots } : restTypography
        tokens.value = { ...tokens.value, typography }
      },
    })
  }
  const headingSlot = slotModel('heading')
  const bodySlot = slotModel('body')

  // Allan-loftet: 4 fontfiler I ALT på tværs af begge slots (kuraterede
  // vægte tæller som filer — de lastes fra CDN'et). Samme resterende budget
  // gives til begge editors; schemaet håndhæver hårdt ved draft-save.
  function slotFiles(slot: FontSlot | null): number {
    if (!slot) return 0
    return slot.source === 'custom' ? Object.keys(slot.files).length : slot.weights.length
  }
  const usedFiles = computed(() => slotFiles(headingSlot.value) + slotFiles(bodySlot.value))
  const remainingBudget = computed(() => MAX_FONT_FILES_TOTAL - usedFiles.value)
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
        v-model="headingSlot"
        slot-key="heading"
        :project-id="projectId"
        :remaining-budget="remainingBudget"
      />
      <FontSlotEditor
        v-model="bodySlot"
        slot-key="body"
        :project-id="projectId"
        :remaining-budget="remainingBudget"
      />
    </div>
  </div>
</template>
