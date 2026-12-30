<script setup lang="ts">
  import { NOTE_MAX } from '~~/lib/limits'
  import { serverErrorText } from '~~/lib/server-errors'
  import type { Tokens } from '~~/server/lib/tokens'
  import {
    MODES,
    poorPairs,
    resolvedColors,
    slotContrast,
    type Mode,
  } from '~~/utils/contrast-pairs'
  import { diffTokens } from '~~/utils/token-diff'

  // What goes live, next to what is live now, and the one button that does it.
  const props = defineProps<{
    projectId: string
    team: string
    /** The address of the brand, without a part. */
    base: string
    live: { version: number; tokens: Tokens } | null
    draft: { revision: string; tokens: Tokens } | null
    canEdit: boolean
  }>()
  const emit = defineEmits<{ published: []; reload: [] }>()
  const { t } = useI18n()

  const mode = ref<Mode>('base')
  const modeName = (m: Mode) => t(m === 'dark' ? 'tokens.modeDark' : 'tokens.modeBase')

  const changes = computed(() =>
    props.draft ? diffTokens(props.live?.tokens ?? {}, props.draft.tokens) : [],
  )
  const changesText = computed(() => {
    const n = changes.value.length
    return props.live ? t('publish.changes', { n }, n) : t('publish.all', { n })
  })
  const same = computed(() => props.live !== null && !changes.value.length)

  const warnings = computed(() => {
    const tokens = props.draft?.tokens
    if (!tokens) return []
    return poorPairs(tokens).map((w) => {
      const colors = resolvedColors(tokens, w.mode)
      // The text first: changing what is behind it changes more of the page.
      const slot = slotContrast(colors, w.fg)?.fix ? w.fg : w.bg
      return {
        ...w,
        key: `${w.mode}-${w.fg}-${w.bg}`,
        ink: colors[w.fg],
        paper: colors[w.bg],
        slot: slotContrast(colors, slot)?.fix ? slot : w.fg,
        fix: slotContrast(colors, slot)?.fix ?? null,
      }
    })
  })
  type Warning = (typeof warnings.value)[number]
  const nameOf = (slot: Warning['fg']) => t(`tokens.color.${slot}`)
  const editorLink = (w: Warning) => `${props.base}/theme?color=${w.slot}&mode=${w.mode}`

  const accepted = ref(false)
  const note = ref('')
  const tried = ref(false)
  const needsTick = computed(() => warnings.value.length > 0 && !accepted.value)
  const noteTooLong = computed(() => note.value.trim().length > NOTE_MAX)

  const publishing = ref(false)
  const error = ref<string | null>(null)
  // The draft the server said no to. The new one may be here before that answer.
  const refused = ref<string | null>(null)
  const outdated = computed(() => refused.value !== null && refused.value === props.draft?.revision)
  const brandLimit = ref<number | null>(null)
  const done = ref<number | null>(null)
  const form = useTemplateRef<HTMLFormElement>('form')
  const doneTitle = useTemplateRef<HTMLElement>('doneTitle')

  // A tick is for the warnings that were on screen, not for the next ones.
  watch(
    () => props.draft?.revision,
    () => {
      accepted.value = false
      tried.value = false
    },
  )

  async function publish() {
    if (publishing.value || !props.draft || same.value) return
    tried.value = true
    error.value = null
    brandLimit.value = null
    if (needsTick.value || noteTooLong.value) {
      const field = needsTick.value ? 'input[type="checkbox"]' : 'textarea'
      form.value?.querySelector<HTMLElement>(field)?.focus()
      return
    }
    publishing.value = true
    const { revision } = props.draft
    try {
      const { version } = await $fetch<{ version: number }>(
        `/api/projects/${props.projectId}/publish`,
        {
          method: 'POST',
          body: {
            note: note.value,
            revision,
            acceptPoorContrast: accepted.value,
          },
        },
      )
      done.value = version
      note.value = ''
      emit('published')
      await nextTick()
      doneTitle.value?.focus()
    } catch (err) {
      const data = (err as { data?: { data?: { code?: string; limit?: number } } }).data?.data
      if (data?.code === 'brand_quota_exceeded') brandLimit.value = data.limit ?? 0
      else if (data?.code === 'draft_changed') {
        refused.value = revision
        if (!outdated.value) error.value = t('publish.outdated')
      } else error.value = serverErrorText(t, err, 'project.publishFailed')
    } finally {
      publishing.value = false
    }
  }
</script>

<template>
  <section v-if="done !== null" class="flex flex-col gap-3" aria-labelledby="publish-title">
    <h2 id="publish-title" ref="doneTitle" class="m-0" tabindex="-1">
      {{ t('publish.done', { version: done }) }}
    </h2>
    <p class="m-0">{{ t('publish.doneBody') }}</p>
    <p class="m-0">
      <NuxtLink :to="`${base}/versions`">{{ t('publish.toVersions') }}</NuxtLink>
    </p>
  </section>

  <GTEmptyState
    v-else-if="!draft"
    :title="t('publish.noDraft')"
    :text="t('publish.noDraftBody')"
    :heading-level="2"
  >
    <GTButton variant="secondary" size="sm" @click="navigateTo(`${base}/theme`)">
      {{ t('publish.toTheme') }}
    </GTButton>
  </GTEmptyState>

  <div v-else class="flex flex-col gap-6">
    <header>
      <h2 class="m-0">{{ t('publish.title') }}</h2>
      <p class="m-0 mt-2">{{ t(live ? 'publish.intro' : 'publish.first') }}</p>
    </header>

    <GTAlert v-if="!canEdit" variant="info" :heading="t('publish.editorOnly')">
      {{ t('publish.editorOnlyBody') }}
    </GTAlert>
    <GTAlert v-if="same" variant="info" :heading="t('publish.same')" />

    <section class="flex flex-col gap-4" :aria-label="t('publish.compare')">
      <div class="flex flex-wrap gap-2" role="group" :aria-label="t('tokens.modeLabel')">
        <GTButton
          v-for="m in MODES"
          :key="m"
          size="sm"
          :variant="mode === m ? 'primary' : 'secondary'"
          :aria-pressed="mode === m"
          @click="mode = m"
        >
          {{ modeName(m) }}
        </GTButton>
      </div>
      <div class="publish-samples">
        <ThemeSample
          v-if="live"
          :tokens="live.tokens"
          :mode="mode"
          :caption="t('publish.live', { version: live.version })"
        />
        <ThemeSample :tokens="draft.tokens" :mode="mode" :caption="t('publish.draft')" />
      </div>
    </section>

    <section v-if="changes.length">
      <!-- A new main colour changes most of the others: folded, so the way to the
           button stays short. -->
      <GTDetails v-if="!live || changes.length > 10" :summary="changesText">
        <TokenChangeList :changes="changes" />
      </GTDetails>
      <template v-else>
        <h3 class="mt-0 mb-2">{{ changesText }}</h3>
        <TokenChangeList :changes="changes" />
      </template>
    </section>

    <section v-if="warnings.length && !same" class="publish-poor">
      <h3 class="m-0">{{ t('publish.poor') }}</h3>
      <ul class="list-reset">
        <li v-for="w in warnings" :key="w.key">
          <!-- The brand's own colours are DATA, so they are bound, not themed. -->
          <span
            class="publish-poor__pair"
            :style="{ color: w.ink, backgroundColor: w.paper }"
            aria-hidden="true"
            >Aa</span
          >
          <div>
            <strong>{{
              t('publish.pair', {
                fg: nameOf(w.fg),
                bg: nameOf(w.bg).toLowerCase(),
                mode: modeName(w.mode).toLowerCase(),
              })
            }}</strong>
            <p class="m-0">
              {{ t('publish.ratio', { ratio: w.ratio.toFixed(1), needs: w.needs }) }}
              {{ t(w.needs === 3 ? 'publish.usedLarge' : 'publish.usedText') }}
            </p>
            <NuxtLink v-if="canEdit" :to="editorLink(w)">{{
              w.fix
                ? t('publish.fix', { color: w.fix, name: nameOf(w.slot).toLowerCase() })
                : t('publish.change', { name: nameOf(w.slot).toLowerCase() })
            }}</NuxtLink>
          </div>
        </li>
      </ul>
    </section>

    <form
      v-if="canEdit"
      ref="form"
      class="publish-form flex flex-col gap-4"
      novalidate
      @submit.prevent="publish"
    >
      <template v-if="!same">
        <div v-if="warnings.length" class="flex flex-col gap-2">
          <GTCheckbox v-model="accepted" :label="t('publish.accept')" />
          <GTAlert v-if="tried && needsTick" variant="error" :heading="t('publish.acceptFirst')" />
        </div>
        <GTTextarea
          v-model="note"
          block
          name="note"
          :rows="3"
          :label="t('publish.note')"
          :help-text="t('publish.noteHelp')"
          :error-text="tried && noteTooLong ? t('publish.noteLong', { max: NOTE_MAX }) : undefined"
          :max-chars="NOTE_MAX"
          :counter-text="(n: number) => t('publish.left', { n })"
          :over-limit-text="(n: number) => t('publish.over', { n })"
        />
      </template>

      <GTAlert v-if="outdated" variant="warning" :heading="t('publish.outdated')">
        <GTButton size="sm" variant="secondary" @click="emit('reload')">
          {{ t('publish.showNew') }}
        </GTButton>
      </GTAlert>
      <GTAlert v-if="error" variant="error" :heading="error" />
      <BrandLimit v-if="brandLimit !== null" kind="live" :limit="brandLimit" :team="team" />

      <div>
        <GTButton type="submit" :loading="publishing" :disabled="same || outdated">
          {{ t('project.publish') }}
        </GTButton>
      </div>
    </form>
  </div>
</template>

<style scoped>
  .publish-samples {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
    gap: 1.5rem;
    max-width: 64rem;
  }

  .publish-form {
    max-width: 40rem;
  }

  .publish-poor {
    padding: 1rem;
    border: 1px solid var(--color-warning);
    border-left-width: 6px;
    border-radius: var(--radius-md);
    background: var(--color-surface-raised);
  }

  .publish-poor li {
    display: flex;
    gap: 1rem;
    margin: 1rem 0 0;
    overflow-wrap: anywhere;
  }

  .publish-poor__pair {
    display: grid;
    flex: none;
    place-items: center;
    width: 3.5rem;
    height: 3.5rem;
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-md);
    font-size: 1.25rem;
    font-weight: 600;
  }
</style>
