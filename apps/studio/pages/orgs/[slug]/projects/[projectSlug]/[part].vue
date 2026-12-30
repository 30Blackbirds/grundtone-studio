<script setup lang="ts">
  import { serverErrorText } from '~~/lib/server-errors'
  import type { Tokens } from '~~/server/lib/tokens'
  import { BRAND_PARTS, isBrandPart } from '~~/lib/main-nav'
  import { themeBody, type StoredTheme, type ThemeChoices } from '~~/utils/theme-source'
  import { fieldStyle } from '~~/utils/tones'

  // Set by a layer that sells higher limits (app.config.ts); unset on self-host.
  const upgradePath = useAppConfig().studio.upgradePath

  // One key for all parts of a brand: changing part must not mount the page
  // again, or unsaved changes to the theme are lost.
  definePageMeta({
    layout: 'app',
    key: (route) => `brand-${String(route.params.slug)}-${String(route.params.projectSlug)}`,
  })

  // Client-rendered (see routeRules `/orgs/**` ssr:false in nuxt.config): this is
  // an authenticated, interactive token editor with no SEO value, and direct/SSR
  // loads hit "[nuxt] instance unavailable" from composables that run after the
  // data awaits below. Rendering on the client sidesteps that class entirely.
  const { t } = useI18n()
  const route = useRoute()
  const slug = computed(() => route.params.slug as string)
  const projectSlug = computed(() => route.params.projectSlug as string)

  interface ProjectRow {
    id: string
    slug: string
    name: string
  }

  const { data: project, error: projectError } = await useAsyncData<ProjectRow | null>(
    () => `project-${slug.value}-${projectSlug.value}`,
    async () => {
      const projects = await $fetch<ProjectRow[]>('/api/projects', {
        headers: useRequestHeaders(['cookie']),
        query: { organizationSlug: slug.value },
      })
      return projects.find((p) => p.slug === projectSlug.value) ?? null
    },
  )

  // Two-layer permissions: effective project role drives every UI gate on
  // this page. Sentry-style mapping (see server/lib/project-access.ts):
  // org owner/manager → project:admin; org admin/member → project:viewer;
  // org billing → no access. Direct project members get exactly the role they
  // were invited for, and the effective role is max(org-mapped, direct).
  const projectId = computed(() => project.value?.id ?? null)
  const { role, canEdit, canManage } = useProjectRole(projectId)

  const part = computed(() => route.params.part)
  const parts = computed(() =>
    BRAND_PARTS.map((id) => ({
      id,
      label: t(`project.parts.${id}`),
      to: `/orgs/${slug.value}/projects/${projectSlug.value}/${id}`,
    })),
  )
  // The API answers 404 for a team the person is not in, so a brand that does
  // not exist and one they may not see look the same.
  const loadFailed = computed(() => {
    const status = projectError.value?.statusCode
    return Boolean(projectError.value) && status !== 403 && status !== 404
  })
  useHead({
    title: () => {
      const page =
        project.value && isBrandPart(part.value)
          ? `${t(`project.parts.${part.value}`)} · ${project.value.name}`
          : t(loadFailed.value ? 'nav.brands' : 'project.notFound')
      return `${page} · ${t('app.name')}`
    },
  })

  type SavedVersion = { id: string; version: number; tokens: Tokens } & ThemeChoices
  interface ConfigResponse {
    draft: SavedVersion | null
    active: (SavedVersion & { publishedAt: string | null }) | null
    defaults: Tokens
  }

  const { data: config, refresh: refreshConfig } = await useAsyncData<ConfigResponse | null>(
    () => `config-${project.value?.id ?? 'none'}`,
    async () => {
      if (!project.value?.id) return null
      return await $fetch<ConfigResponse>(`/api/projects/${project.value.id}/config`, {
        headers: useRequestHeaders(['cookie']),
      })
    },
  )

  function savedTheme(): StoredTheme {
    const saved = config.value?.draft ?? config.value?.active
    if (!saved) return { tokens: config.value?.defaults ?? {}, source: null }
    const { tokens, seeds, overrides } = saved
    return { tokens, source: seeds && { seeds, overrides } }
  }
  const theme = ref(savedTheme())
  const tokens = computed(() => theme.value.tokens)

  // What a person chose, not the colours made from it: undoing a change by hand
  // is then the same as no change.
  const choices = computed(() => JSON.stringify(themeBody(theme.value)))
  const initialTokens = ref(choices.value)
  const isDirty = computed(() => choices.value !== initialTokens.value)
  const saving = ref(false)
  const publishing = ref(false)
  const error = ref<string | null>(null)
  // Active-brand cap (riff bfxmm7xktk6xkfanh5eennva): a plan limit, not a
  // failure — rendered like the project quota on the org page, not as an error.
  const brandLimit = ref<number | null>(null)
  const toast = useToast()

  async function saveDraft(opts: { silent?: boolean } = {}) {
    if (!project.value?.id) return
    saving.value = true
    error.value = null
    try {
      await $fetch(`/api/projects/${project.value.id}/config`, {
        method: 'POST',
        body: themeBody(theme.value),
      })
      initialTokens.value = choices.value
      await refreshConfig()
      // Silent when called as part of publish — one toast per user action.
      if (!opts.silent) toast.success(t('toasts.draftSaved'))
    } catch (err) {
      error.value = serverErrorText(t, err, 'project.saveFailed')
    } finally {
      saving.value = false
    }
  }

  async function publish() {
    if (!project.value?.id) return
    publishing.value = true
    error.value = null
    brandLimit.value = null
    try {
      if (isDirty.value) {
        await saveDraft({ silent: true })
        // Not saved: publishing now would send out the draft from before.
        if (error.value) return
      }
      await $fetch(`/api/projects/${project.value.id}/publish`, { method: 'POST' })
      await refreshConfig()
      toast.success(t('toasts.published'))
    } catch (err) {
      const data = (err as { data?: { data?: { code?: string; limit?: number } } }).data?.data
      if (data?.code === 'brand_quota_exceeded') {
        brandLimit.value = data.limit ?? 0
      } else {
        error.value = serverErrorText(t, err, 'project.publishFailed')
      }
    } finally {
      publishing.value = false
    }
  }

  function discardChanges() {
    theme.value = savedTheme()
    initialTokens.value = choices.value
    // The fields hold text of their own, also text that is not a colour.
    editorKey.value++
  }

  // Import and go-back change the tokens on the server. The editor holds its own
  // copy, so it has to take the new ones, or the next save writes the old back.
  async function reloadEditor() {
    await refreshConfig()
    if (!config.value) {
      error.value = t('project.reloadFailed')
      return
    }
    discardChanges()
  }

  const editorKey = ref(0)
  const editorMode = ref<'base' | 'dark'>('base')

  const hasDraft = computed(() => Boolean(config.value?.draft))
  const draftState = computed(() => {
    if (isDirty.value) return t('project.state.unsaved')
    if (hasDraft.value) return t('project.state.draft')
    return config.value?.active ? t('project.state.live') : t('project.state.new')
  })

  // Follows the editor, so the page changes with the colour. A brand nobody has
  // worked on yet has no colour of its own: the defaults are not its choice.
  const fieldColor = computed(() =>
    isDirty.value || hasDraft.value || config.value?.active
      ? (tokens.value.colors?.primary ?? null)
      : null,
  )

  // Export lives in a modal opened from the header action above.
  const showExport = ref(false)
  // Import is editor-only all the way through: the endpoint demands editor even
  // for the dry run, so a viewer would get a 403 on the analyse step rather
  // than a report.
  const showImport = ref(false)
</script>

<template>
  <section v-if="!project || !isBrandPart(part)" class="p-6">
    <h1 class="visually-hidden">{{ t(loadFailed ? 'nav.brands' : 'project.notFound') }}</h1>
    <GTAlert v-if="loadFailed" variant="error" :heading="t('project.loadFailed')" />
    <GTEmptyState v-else :title="t('project.notFound')">
      <GTButton variant="secondary" size="sm" @click="navigateTo(`/orgs/${slug}`)">
        {{ t('project.all') }}
      </GTButton>
    </GTEmptyState>
  </section>

  <div v-else>
    <!-- The brand's own colour is DATA, so it is bound, not themed. -->
    <header class="field" :style="fieldStyle(fieldColor)">
      <ToneBars class="field__tones" :color="fieldColor" on-field />
      <div class="field__in">
        <PageBackLink :to="`/orgs/${slug}`" :label="t('project.all')" />
        <h1 class="field__name">{{ project.name }}</h1>
        <p class="field__state">
          <span>{{
            config?.active
              ? t('project.active', { version: config.active.version })
              : t('project.notPublished')
          }}</span>
          <span v-if="isDirty || hasDraft">{{ t('project.draftWaiting') }}</span>
        </p>
      </div>
      <nav class="brand-nav" :aria-label="t('project.partsLabel', { name: project.name })">
        <NuxtLink
          v-for="p in parts"
          :key="p.id"
          :to="p.to"
          class="brand-nav__link"
          :aria-current="p.id === part ? 'page' : undefined"
        >
          {{ p.label }}
        </NuxtLink>
      </nav>
    </header>

    <section class="p-6">
      <div
        v-if="part === 'theme' || isDirty || (canEdit && hasDraft)"
        class="flex flex-wrap gap-3 mb-6"
      >
        <p v-if="part === 'theme'" class="m-0 self-center text-secondary" role="status">
          {{ draftState }}
        </p>
        <GTButton
          v-if="isDirty"
          variant="secondary"
          :disabled="saving || publishing"
          @click="discardChanges"
        >
          {{ t('project.discard') }}
        </GTButton>
        <GTButton
          v-if="isDirty && canEdit"
          variant="secondary"
          :loading="saving"
          :disabled="publishing"
          @click="saveDraft()"
        >
          {{ t('project.saveDraft') }}
        </GTButton>
        <GTButton
          v-if="canEdit && (isDirty || hasDraft)"
          :loading="publishing"
          :disabled="saving"
          @click="publish"
        >
          {{ t('project.publish') }}
        </GTButton>
        <!-- Export is open to everyone who can see the brand: the tokens are theirs. -->
        <template v-if="part === 'theme'">
          <GTButton variant="secondary" @click="showExport = true">
            {{ t('dtcgExport.action') }}
          </GTButton>
          <GTButton v-if="canEdit" variant="secondary" @click="showImport = true">
            {{ t('dtcgImport.action') }}
          </GTButton>
        </template>
      </div>

      <GTAlert v-if="error" variant="error" :heading="error" class="mb-4" />
      <GTAlert
        v-if="brandLimit !== null"
        variant="info"
        :heading="t('quota.brandHeading')"
        class="mb-4"
      >
        <p class="m-0 mb-3">{{ t('quota.brandBody', { limit: brandLimit }) }}</p>
        <div class="flex gap-3 items-center">
          <GTButton v-if="upgradePath" size="sm" @click="navigateTo(`${upgradePath}?org=${slug}`)">
            {{ t('quota.cta') }}
          </GTButton>
          <GTButton variant="unstyled" size="sm" @click="brandLimit = null">
            {{ t('quota.later') }}
          </GTButton>
        </div>
      </GTAlert>

      <template v-if="part === 'theme'">
        <!-- In-app-hjælp v1 (launch-krav: self-serve-support): publicerings-
             flowet er support-driver #1 — forklaringen bor hvor beslutningen
             tages, ikke i et eksternt dok. -->
        <GTDetails :summary="t('help.publishHelp.summary')" variant="subtle" class="mb-4">
          <ul class="m-0 pl-4 text-sm flex flex-col gap-2">
            <li>{{ t('help.publishHelp.draft') }}</li>
            <li>{{ t('help.publishHelp.publish') }}</li>
            <li>{{ t('help.publishHelp.versions') }}</li>
          </ul>
        </GTDetails>
        <div class="editor-layout">
          <!-- Not before the role is known, or an editor sees "View only" first. -->
          <TokenEditor
            v-if="role"
            :key="editorKey"
            v-model="theme"
            v-model:mode="editorMode"
            :project-id="project.id"
            :can-edit="canEdit"
          />
          <div v-else />
          <div class="editor-layout__preview">
            <ClientOnly>
              <BrandPreview
                :tokens="tokens"
                :mode="editorMode"
                :name="project.name"
                :project-id="project.id"
              />
            </ClientOnly>
          </div>
        </div>
      </template>

      <template v-else-if="part === 'keys'">
        <GTAlert v-if="role && !canManage" variant="info" :heading="t('project.keysAdminOnly')">
          {{ t('project.keysAdminOnlyBody') }}
        </GTAlert>
        <ApiKeyManager v-else-if="role" :project-id="project.id" :can-manage="canManage" />
      </template>

      <template v-else-if="part === 'versions'">
        <GTAlert
          v-if="isDirty && canEdit"
          variant="info"
          :heading="t('project.unsavedFirst')"
          class="mb-4"
        />
        <VersionHistory
          :project-id="project.id"
          :can-manage="canEdit && !isDirty"
          @activated="reloadEditor"
        />
      </template>

      <template v-else>
        <ProjectMembersManager :project-id="project.id" :can-manage="canManage" />
      </template>

      <!-- Import: upload → report → save as draft, in a modal for the same reason
         as export — the report is the point, and it is read without leaving the
         project (KH-1044 I11). A save reloads the editor, so the draft it just
         wrote is the one on screen. The report compares with what is stored, so
         unsaved changes have to be saved or discarded first. -->
      <GTModal :open="showImport" :title="t('dtcgImport.title')" @update:open="showImport = $event">
        <GTAlert v-if="isDirty" variant="info" :heading="t('project.unsavedFirst')" />
        <DtcgImport v-else :project-id="project.id" :can-edit="canEdit" @saved="reloadEditor" />
      </GTModal>

      <!-- The export report is the point of the action, so it opens where it can
         be read without leaving the project (KH-1005 E8). -->
      <GTModal :open="showExport" :title="t('dtcgExport.title')" @update:open="showExport = $event">
        <DtcgExport
          hide-heading
          :project-id="project.id"
          :has-draft="Boolean(config?.draft)"
          :has-active="Boolean(config?.active)"
          :revision="`${config?.active?.id ?? ''}:${initialTokens}`"
        />
      </GTModal>
    </section>
  </div>
</template>
