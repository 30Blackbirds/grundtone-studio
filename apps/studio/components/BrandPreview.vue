<script setup lang="ts">
  import { applyThemeToDOM } from '@grundtone/vue'
  import type { Tokens } from '~~/server/lib/tokens'
  import { brandFileUrl, pictureOf, type Picture } from '~~/utils/brand-files'
  import { loadCuratedFont } from '~~/utils/curated-font-css'
  import { FONT_SLOTS, SLOT_FAMILY } from '~~/utils/fonts'
  import { previewFamily, previewFontFamily, previewTheme } from '~~/utils/preview-theme'
  import { fieldStyle } from '~~/utils/tones'

  // A brand's theme on real components: as a page, as a set of components, and
  // on a phone. It follows unsaved changes; Studio keeps its own look.
  const props = defineProps<{
    tokens: Tokens
    mode: 'base' | 'dark'
    name: string
    projectId: string
  }>()
  const { t } = useI18n()

  const VIEWS = ['page', 'components', 'phone'] as const
  const view = ref<(typeof VIEWS)[number]>('page')
  const whole = ref(false)

  const root = useTemplateRef<HTMLDivElement>('root')
  const failed = ref(false)
  const missingFonts = ref<string[]>([])

  const slots = computed(() => props.tokens.typography?.slots ?? {})
  const primary = computed(() => previewTheme(props.tokens, props.mode).colors.primary)
  // A new file has a new address, so one that failed never hides the next.
  const broken = ref<string[]>([])
  function urlOf(kind: Picture): string | null {
    const picture = pictureOf(props.tokens.assets, kind)
    const url = picture ? brandFileUrl(props.projectId, picture.file) : null
    return url && !broken.value.includes(url) ? url : null
  }
  const logoUrl = computed(() => urlOf(props.mode === 'dark' ? 'logoDark' : 'logo'))
  const iconUrl = computed(() => urlOf(view.value === 'phone' ? 'appIcon' : 'favicon'))

  function apply() {
    if (!root.value) return
    try {
      applyThemeToDOM(previewTheme(props.tokens, props.mode), root.value)
      for (const key of FONT_SLOTS) {
        const slot = slots.value[key]
        if (!slot) continue
        root.value.style.setProperty(
          `--font-family-${SLOT_FAMILY[key]}`,
          previewFontFamily(slot, key),
        )
      }
      failed.value = false
    } catch {
      // The person is told, or the old look would pass for the new one.
      failed.value = true
    }
  }

  // A theme is dozens of CSS properties. Once per step of a colour being dragged
  // is wasted work, and 50 ms still feels live.
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(
    () => [props.tokens, props.mode],
    () => {
      clearTimeout(timer)
      timer = setTimeout(apply, 50)
    },
    { deep: true },
  )
  // The element is new when the view changes.
  watch(view, apply, { flush: 'post' })

  let faces: FontFace[] = []
  function dropFaces() {
    for (const face of faces) document.fonts.delete(face)
    faces = []
  }
  let run = 0
  async function loadFonts() {
    const mine = ++run
    const loaded: FontFace[] = []
    const missing: string[] = []
    for (const role of FONT_SLOTS) {
      const slot = slots.value[role]
      if (!slot) continue
      try {
        if (slot.source === 'curated') {
          await loadCuratedFont(slot.family, slot.weights)
          continue
        }
        for (const [weight, file] of Object.entries(slot.files)) {
          const url = brandFileUrl(props.projectId, file)
          loaded.push(await new FontFace(previewFamily(role), `url("${url}")`, { weight }).load())
        }
      } catch {
        missing.push(slot.family)
      }
    }
    if (mine !== run) return
    dropFaces()
    faces = loaded
    for (const face of loaded) document.fonts.add(face)
    missingFonts.value = missing
  }
  watch(() => JSON.stringify(slots.value), loadFonts)

  onMounted(() => {
    apply()
    void loadFonts()
  })
  onBeforeUnmount(() => {
    run++
    clearTimeout(timer)
    dropFaces()
  })
</script>

<template>
  <figure class="brand-preview" :data-whole="whole">
    <div class="brand-preview__head">
      <figcaption>
        {{ t(mode === 'dark' ? 'preview.captionDark' : 'preview.captionLight') }}
      </figcaption>
      <div class="flex gap-2" role="group" :aria-label="t('preview.showOn')">
        <GTButton
          v-for="v in VIEWS"
          :key="v"
          size="sm"
          :variant="view === v ? 'primary' : 'secondary'"
          :aria-pressed="view === v"
          @click="view = v"
        >
          {{ t(`preview.view.${v}`) }}
        </GTButton>
      </div>
    </div>

    <GTAlert v-if="failed" variant="error" :heading="t('preview.failed')" />
    <GTAlert
      v-if="missingFonts.length"
      variant="warning"
      :heading="t('preview.fontMissing', { name: missingFonts.join(', ') })"
    />

    <!-- `inert`: a picture of the theme. Nothing in it can be used. -->
    <div class="brand-preview__window" :class="`brand-preview__window--${view}`" inert>
      <!-- The brand's own colour is DATA, so it is bound, not themed. -->
      <div v-if="view === 'page'" class="brand-preview__tab">
        <span>
          <img
            v-if="iconUrl"
            class="brand-preview__icon"
            :src="iconUrl"
            alt=""
            @error="broken.push(iconUrl)"
          />
          <b v-else class="brand-preview__icon" :style="fieldStyle(primary)">
            {{ name.charAt(0) }}
          </b>
          {{ name }}
        </span>
      </div>
      <div v-else-if="view === 'phone'" class="brand-preview__home" :style="fieldStyle(primary)">
        <img
          v-if="iconUrl"
          class="brand-preview__icon"
          :src="iconUrl"
          alt=""
          @error="broken.push(iconUrl)"
        />
        <b v-else class="brand-preview__icon">{{ name.charAt(0) }}</b>
        {{ name }}
      </div>

      <div ref="root" :key="view" class="brand-preview__app">
        <div v-if="view === 'components'" class="brand-preview__body">
          <GTBreadcrumb
            :items="[
              { label: t('preview.sample.events'), href: '#' },
              { label: t('preview.sample.friday') },
            ]"
          />
          <p class="brand-preview__h">{{ t('preview.sample.heading') }}</p>
          <p>
            {{ t('preview.sample.paragraph') }}
            <span class="brand-preview__link">{{ t('preview.sample.link') }}</span>
          </p>
          <p>{{ t('preview.sample.code') }} <code class="brand-preview__code">SOL-1994</code></p>
          <div class="brand-preview__row">
            <GTButton>{{ t('preview.sample.buy') }}</GTButton>
            <GTButton variant="secondary">{{ t('preview.sample.save') }}</GTButton>
            <GTButton variant="outlined">{{ t('preview.sample.share') }}</GTButton>
            <GTButton disabled>{{ t('preview.sample.soldOut') }}</GTButton>
          </div>
          <GTInput
            :label="t('preview.sample.name')"
            :placeholder="t('preview.sample.namePlaceholder')"
          />
          <GTInput
            model-value="woody@"
            :label="t('preview.sample.email')"
            :error-text="t('preview.sample.emailError')"
          />
          <GTSelect
            model-value="2"
            :label="t('preview.sample.tickets')"
            :options="[{ value: '2', label: t('preview.sample.twoTickets') }]"
          />
          <GTCheckbox :model-value="true" :label="t('preview.sample.programme')" />
          <GTToggle :model-value="true" :label="t('preview.sample.remind')" />
          <div class="brand-preview__row">
            <GTBadge variant="success">{{ t('preview.sample.paid') }}</GTBadge>
            <GTBadge variant="warning">{{ t('preview.sample.fewLeft') }}</GTBadge>
            <GTBadge variant="error">{{ t('preview.sample.soldOut') }}</GTBadge>
            <GTBadge variant="info">{{ t('preview.sample.new') }}</GTBadge>
          </div>
          <GTDetails :summary="t('preview.sample.question')" open>
            {{ t('preview.sample.answer') }}
          </GTDetails>
          <GTAlert variant="success" :heading="t('preview.sample.bought')" />
          <GTAlert variant="warning" :heading="t('preview.sample.fewLeftLong')" />
          <GTAlert variant="error" :heading="t('preview.sample.payFailed')" />
        </div>

        <template v-else>
          <div class="brand-preview__bar">
            <img v-if="logoUrl" :src="logoUrl" alt="" @error="broken.push(logoUrl)" />
            <strong>{{ name }}</strong>
            <span class="brand-preview__link">{{ t('preview.sample.tickets') }}</span>
          </div>
          <div class="brand-preview__hero">
            <p class="brand-preview__h">{{ t('preview.sample.event') }}</p>
            <p>{{ t('preview.sample.doors') }}</p>
          </div>
          <div class="brand-preview__body">
            <p>
              {{ t('preview.sample.paragraph') }}
              <span class="brand-preview__link">{{ t('preview.sample.link') }}</span>
            </p>
            <p class="brand-preview__second">{{ t('preview.sample.seats') }}</p>
            <p>{{ t('preview.sample.code') }} <code class="brand-preview__code">SOL-1994</code></p>
            <div class="brand-preview__row">
              <GTButton size="sm">{{ t('preview.sample.buy') }}</GTButton>
              <GTButton size="sm" variant="secondary">{{ t('preview.sample.save') }}</GTButton>
              <GTButton size="sm" variant="outlined">{{ t('preview.sample.share') }}</GTButton>
            </div>
            <div class="brand-preview__card">
              <GTInput
                size="sm"
                :label="t('preview.sample.email')"
                :placeholder="t('preview.sample.emailPlaceholder')"
              />
              <div class="brand-preview__row">
                <GTBadge variant="success">{{ t('preview.sample.paid') }}</GTBadge>
                <GTBadge variant="warning">{{ t('preview.sample.fewLeft') }}</GTBadge>
                <GTBadge variant="error">{{ t('preview.sample.soldOut') }}</GTBadge>
                <GTBadge variant="info">{{ t('preview.sample.new') }}</GTBadge>
              </div>
            </div>
            <GTAlert variant="info" :heading="t('preview.sample.moved')">
              {{ t('preview.sample.movedBody') }}
            </GTAlert>
          </div>
        </template>
      </div>
    </div>

    <GTButton
      class="brand-preview__more"
      variant="unstyled"
      size="sm"
      :aria-expanded="whole"
      @click="whole = !whole"
    >
      {{ t(whole ? 'preview.less' : 'preview.more') }}
    </GTButton>
  </figure>
</template>

<style scoped>
  .brand-preview {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    margin: 0;
    padding: 2px;
  }

  .brand-preview__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
  }

  .brand-preview__window {
    overflow: hidden;
    border-radius: var(--radius-md);
    box-shadow: 0 0 0 1px var(--color-border-strong);
  }

  .brand-preview__window--phone {
    align-self: center;
    width: 22rem;
    max-width: calc(100% - 20px);
    margin: 10px 0;
    border-radius: 28px;
    box-shadow:
      0 0 0 8px var(--color-text),
      0 0 0 9px var(--color-border-strong);
  }

  .brand-preview__tab {
    padding: 0.5rem 0.75rem 0;
    background: var(--color-surface-alt);
  }

  .brand-preview__tab > span {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    max-width: 100%;
    padding: 0.5rem 1rem;
    border-radius: var(--radius-md) var(--radius-md) 0 0;
    background: var(--color-surface);
    font-size: var(--font-size-sm);
  }

  .brand-preview__icon {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 1.25rem;
    height: 1.25rem;
    border-radius: 4px;
    background: var(--field);
    color: var(--field-ink);
    font-size: 0.75rem;
    line-height: 1;
  }

  img.brand-preview__icon {
    background: none;
    object-fit: contain;
  }

  .brand-preview__home img.brand-preview__icon {
    background: var(--color-surface);
  }

  .brand-preview__home {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    padding: 1.5rem;
    background: var(--field);
    color: var(--field-ink);
    font-size: var(--font-size-sm);
  }

  .brand-preview__home .brand-preview__icon {
    width: 3.75rem;
    height: 3.75rem;
    border-radius: 14px;
    box-shadow: 0 0 0 2px var(--field-ink);
    font-size: 1.75rem;
  }

  .brand-preview__app {
    background: var(--color-background);
    color: var(--color-text);
    font-family: var(--font-family-base);

    --button-raise: 0px;
  }

  .brand-preview__app p {
    margin: 0;
  }

  .brand-preview__bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
    padding: 0.75rem var(--space-lg);
    background: var(--color-surface);
  }

  .brand-preview__bar img {
    max-width: 9rem;
    max-height: 2.25rem;
  }

  .brand-preview__bar strong {
    flex: 1 1 4rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .brand-preview__hero {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 0.5rem;
    min-height: 12rem;
    padding: var(--space-lg);
    background: var(--color-primary);
    color: var(--color-on-primary);
  }

  .brand-preview__h {
    font-family: var(--font-family-heading);
    font-size: 2rem;
    font-weight: 600;
    line-height: 1.1;
  }

  .brand-preview__body {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
    padding: var(--space-lg);
  }

  .brand-preview__link {
    color: var(--color-primary);
    text-decoration: underline;
  }

  .brand-preview__code {
    font-family: var(--font-family-mono);
  }

  .brand-preview__second {
    color: var(--color-text-secondary);
  }

  .brand-preview__row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-sm);
  }

  .brand-preview__card {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
    padding: var(--space-md);
    border: 1px solid var(--color-border-light);
    border-radius: var(--radius-lg);
    background: var(--color-surface-raised);
  }

  .brand-preview__more {
    display: none;
  }

  /* The preview shows buttons as a customer's app gets them, without Studio's
     raised edge. The design system has no way to switch it off for a part of a
     page, so its plain colours are repeated here. Fields for the same reason. */
  .brand-preview__app :deep(:is(.gt-input, .gt-select)) {
    background-color: var(--color-background);
  }

  .brand-preview__app :deep(.gt-btn:is(.gt-btn--primary, .gt-btn--secondary)) {
    border-color: transparent;
  }

  .brand-preview__app :deep(.gt-btn.gt-btn--outlined) {
    border-color: var(--color-border-medium);
    background: transparent;
    color: var(--color-primary);
  }

  /* Where the preview stands above the fields (see .editor-layout in app.css). */
  @media (width <= 1100px) {
    .brand-preview[data-whole='false'] .brand-preview__window {
      max-height: 11.5rem;
    }

    .brand-preview[data-whole='false'] .brand-preview__hero {
      min-height: 0;
    }

    .brand-preview[data-whole='false'] .brand-preview__h {
      font-size: 1.5rem;
    }

    .brand-preview__more {
      display: inline-flex;
      align-self: flex-start;
      padding-block: 0.25rem 0.75rem;
      text-decoration: underline;
    }
  }
</style>
