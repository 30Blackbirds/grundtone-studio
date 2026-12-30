<script setup lang="ts">
  import { toHex } from '~~/utils/css-values'
  import { resolvedColors } from '~~/utils/contrast-pairs'
  import { describeTheme, makeFromBrand, setSeeds, type StoredTheme } from '~~/utils/theme-source'

  // An older brand gets a theme made from its brand colours, only when somebody
  // chooses it: the old and the new are shown next to each other first.
  const props = defineProps<{ theme: StoredTheme; mode: 'base' | 'dark' }>()
  const emit = defineEmits<{ accept: [theme: StoredTheme]; cancel: [] }>()
  const { t } = useI18n()

  const primary = toHex(resolvedColors(props.theme.tokens, 'base').primary) ?? '#0059b3'
  const keep = ref(false)
  const made = ref(makeFromBrand(props.theme, primary, false))
  watch(keep, (value) => {
    made.value = setSeeds(makeFromBrand(props.theme, primary, value), made.value.source!.seeds)
  })

  const kept = computed(() => {
    const { light, dark } = describeTheme(props.theme).overrides
    return [light, dark].flatMap((c) => Object.keys(c).filter((slot) => slot !== 'primary')).length
  })

  const title = useTemplateRef<HTMLElement>('title')
  onMounted(() => title.value?.focus())
</script>

<template>
  <section class="flex flex-col gap-4" aria-labelledby="make-theme-title">
    <div>
      <h2 id="make-theme-title" ref="title" class="text-lg mt-0 mb-1" tabindex="-1">
        {{ t('makeTheme.title') }}
      </h2>
      <p class="text-secondary text-sm m-0">{{ t('makeTheme.hint') }}</p>
    </div>

    <BrandColors v-model="made" />

    <GTCheckbox v-if="kept" v-model="keep" :label="t('makeTheme.keep', { count: kept }, kept)" />

    <div class="make-theme__samples" role="group" :aria-label="t('makeTheme.group')">
      <ThemeSample :tokens="theme.tokens" :mode="mode" :caption="t('makeTheme.old')" />
      <ThemeSample :tokens="made.tokens" :mode="mode" :caption="t('makeTheme.new')" />
    </div>

    <div class="flex flex-wrap gap-3">
      <GTButton @click="emit('accept', made)">{{ t('makeTheme.accept') }}</GTButton>
      <GTButton variant="secondary" @click="emit('cancel')">{{ t('app.cancel') }}</GTButton>
    </div>
  </section>
</template>

<style scoped>
  .make-theme__samples {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
    gap: 1rem;
  }
</style>
