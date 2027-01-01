<script setup lang="ts">
  import type { RouteLocationNormalized } from 'vue-router'
  import { serverErrorText } from '~~/lib/server-errors'
  import type { ColorSlot, Tokens } from '~~/server/lib/tokens'
  import { COLOR_SLOT_GROUPS } from '~~/utils/color-slot-groups'
  import { BRAND_MENU, isBrandPart } from '~~/lib/main-nav'
  import type { Mode } from '~~/utils/contrast-pairs'
  import { themeBody, type StoredTheme, type ThemeChoices } from '~~/utils/theme-source'
  import { fieldStyle } from '~~/utils/tones'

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

  // Changes that are not saved live in this page only. Its own parts keep them.
  const leavingTo = ref<string | null>(null)
  let mayLeave = false
  function askBeforeLeaving(to: RouteLocationNormalized, from: RouteLocationNormalized) {
    const sameBrand =
      to.name === from.name &&
      ['slug', 'projectSlug'].every(
        (k) => Reflect.get(to.params, k) === Reflect.get(from.params, k),
      )
    if (mayLeave || sameBrand || !isDirty.value || !canEdit.value) return true
    leavingTo.value = to.fullPath
    return false
  }
  onBeforeRouteLeave(askBeforeLeaving)
  onBeforeRouteUpdate(askBeforeLeaving)
  // The browser shows its own words here.
  function askBeforeClosing(event: BeforeUnloadEvent) {
    if (isDirty.value && canEdit.value) event.preventDefault()
  }
  onMounted(() => window.addEventListener('beforeunload', askBeforeClosing))
  onBeforeUnmount(() => window.removeEventListener('beforeunload', askBeforeClosing))
  async function leave(save: boolean) {
    const to = leavingTo.value
    if (save) await saveDraft({ silent: true })
    leavingTo.value = null
    if (!to || (save && error.value)) return
    mayLeave = true
    await navigateTo(to)
    mayLeave = false
  }
  /** Unsaved changes to this brand are asked about on the way. */
  const openCopy = (made: string) => navigateTo(`/orgs/${slug.value}/projects/${made}/theme`)
  /** Changes that are not saved have nowhere to go, so nothing is asked. */
  async function leaveDeleted() {
    mayLeave = true
    await navigateTo(`/orgs/${slug.value}`)
  }
  const projectSlug = computed(() => route.params.projectSlug as string)

  interface ProjectRow {
    id: string
    slug: string
    name: string
    client: { id: string; name: string } | null
  }

  const {
    data: project,
    error: projectError,
    refresh: refreshProject,
  } = await useAsyncData<ProjectRow | null>(
    () => `project-${slug.value}-${projectSlug.value}`,
    async () => {
      const projects = await $fetch<ProjectRow[]>('/api/projects', {
        headers: useRequestHeaders(['cookie']),
        query: { organizationSlug: slug.value },
      })
      return projects.find((p) => p.slug === projectSlug.value) ?? null
    },
  )

  // The person's role on this brand, from the team, its client or the brand itself.
  // server/lib/local-authorizer.ts decides it.
  const projectId = computed(() => project.value?.id ?? null)
  const { role, canEdit, canManage } = useProjectRole(projectId)
  const { canCreateProjects, role: teamRole } = useOrgContext()

  const part = computed(() => route.params.part)
  const base = computed(() => `/orgs/${slug.value}/projects/${projectSlug.value}`)
  const parts = computed(() =>
    // Someone with only this brand does not see who else is in the team.
    BRAND_MENU.filter((id) => id !== 'people' || canManage.value || teamRole.value !== null).map(
      (id) => ({
        id,
        label: t(`project.parts.${id}`),
        to: `${base.value}/${id}`,
      }),
    ),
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
    draft: (SavedVersion & { revision: string }) | null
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
  const error = ref<string | null>(null)
  const toast = useToast()

  async function saveDraft(opts: { silent?: boolean } = {}) {
    if (!project.value?.id) return
    saving.value = true
    error.value = null
    try {
      const { sameAsLive } = await $fetch<{ sameAsLive: boolean }>(
        `/api/projects/${project.value.id}/config`,
        { method: 'POST', body: themeBody(theme.value) },
      )
      initialTokens.value = choices.value
      await refreshConfig()
      // Silent on the way to publishing: the next page says what is stored.
      if (!opts.silent) toast.success(t(sameAsLive ? 'toasts.sameAsLive' : 'toasts.draftSaved'))
    } catch (err) {
      error.value = serverErrorText(t, err, 'project.saveFailed')
    } finally {
      saving.value = false
    }
  }

  /** What is published is what is stored, so changes are saved first. */
  async function toPublish() {
    if (isDirty.value) await saveDraft({ silent: true })
    if (!error.value) await navigateTo(`${base.value}/publish`)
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

  const askDelete = ref(false)
  const deleting = ref(false)
  const brandName = useTemplateRef<HTMLElement>('brandName')
  async function deleteDraft() {
    if (!project.value?.id) return
    deleting.value = true
    error.value = null
    let gone = 'toasts.draftDeleted'
    try {
      await $fetch(`/api/projects/${project.value.id}/config`, { method: 'DELETE' })
    } catch (err) {
      // Somebody was faster: the draft is gone, which is what was asked for.
      if ((err as { data?: { data?: { code?: string } } }).data?.data?.code === 'no_draft') {
        gone = 'toasts.draftAlreadyGone'
      } else {
        error.value = serverErrorText(t, err, 'project.deleteDraft.failed')
      }
    }
    deleting.value = false
    askDelete.value = false
    if (error.value) return
    await reloadEditor()
    toast.success(t(gone))
    // The button that had the focus is gone.
    brandName.value?.focus()
  }

  const editorKey = ref(0)
  // A link can point at one colour: `?color=text&mode=dark`.
  const editorMode = ref<Mode>('base')
  const showColor = computed(() => {
    const wanted = route.query.color as ColorSlot
    return COLOR_SLOT_GROUPS.some((g) => g.slots.includes(wanted)) ? wanted : undefined
  })
  watch(
    () => [part.value, route.query.mode] as const,
    ([to, mode], from) => {
      if (to === 'theme' && (mode === 'dark' || mode === 'base')) editorMode.value = mode
      // Somebody else may have saved since this page was opened, and what is
      // looked at here is what goes live or what an app gets.
      if ((to === 'publish' || to === 'try' || to === 'posts') && from && !isDirty.value)
        void reloadEditor()
    },
    { immediate: true },
  )

  const hasDraft = computed(() => Boolean(config.value?.draft))
  /** What posts and banners look like: what is live, or the draft until then. */
  const look = computed(() => {
    const { active, draft, defaults } = config.value ?? {}
    const saved = active ?? draft
    return { tokens: saved?.tokens ?? defaults ?? {}, seeds: saved?.seeds ?? null }
  })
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
        <h1 ref="brandName" class="field__name" tabindex="-1">{{ project.name }}</h1>
        <p class="field__state">
          <span v-if="project.client">{{ t('clients.of', { name: project.client.name }) }}</span>
          <span>{{
            config?.active
              ? t('project.active', { version: config.active.version })
              : t('project.notPublished')
          }}</span>
          <span v-if="isDirty || hasDraft">{{ t('project.draftWaiting') }}</span>
        </p>
        <BrandMenu
          v-if="canEdit"
          :brand="project"
          :team="slug"
          :unsaved="isDirty"
          :can-rename="teamRole !== null"
          :can-copy="canCreateProjects"
          :can-move="canCreateProjects"
          :can-delete="canManage"
          @renamed="refreshProject()"
          @moved="refreshProject()"
          @copied="openCopy"
          @deleted="leaveDeleted"
        />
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
        <GTButton v-if="isDirty" variant="secondary" :disabled="saving" @click="discardChanges">
          {{ t('project.discard') }}
        </GTButton>
        <GTButton
          v-if="isDirty && canEdit"
          variant="secondary"
          :loading="saving"
          @click="saveDraft()"
        >
          {{ t('project.saveDraft') }}
        </GTButton>
        <GTButton
          v-if="canEdit && part !== 'publish' && (isDirty || hasDraft)"
          :disabled="saving"
          @click="toPublish"
        >
          {{ t('publish.open') }}
        </GTButton>
        <GTButton
          v-if="canEdit && part !== 'try' && hasDraft"
          variant="secondary"
          @click="navigateTo(`${base}/try`)"
        >
          {{ t('tryDraft.open') }}
        </GTButton>
        <GTButton
          v-if="canEdit && hasDraft && config?.active && !isDirty && part !== 'publish'"
          variant="secondary"
          @click="askDelete = true"
        >
          {{ t('project.deleteDraft.action') }}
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
            :brand-name="project.name"
            :can-edit="canEdit"
            :show-color="showColor"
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

      <template v-else-if="part === 'publish'">
        <GTAlert v-if="isDirty" variant="info" :heading="t('project.unsavedFirst')" />
        <PublishReview
          v-else-if="role && config"
          :project-id="project.id"
          :team="slug"
          :base="base"
          :live="config.active"
          :draft="config.draft"
          :can-edit="canEdit"
          @published="reloadEditor"
          @reload="reloadEditor"
        />
      </template>

      <template v-else-if="part === 'keys' || part === 'try'">
        <GTAlert v-if="role && !canEdit" variant="info" :heading="t('project.keysAdminOnly')">
          {{ t('project.keysAdminOnlyBody') }}
        </GTAlert>
        <TryDraft
          v-else-if="role && part === 'try'"
          :project-id="project.id"
          :base="base"
          :has-draft="hasDraft"
          :unsaved="isDirty"
          :live-version="config?.active?.version ?? null"
        />
        <ApiKeyManager
          v-else-if="role"
          :project-id="project.id"
          :can-manage="canManage"
          :base="base"
          :published="Boolean(config?.active)"
        />
      </template>

      <PostsAndBanners
        v-else-if="part === 'posts' && config"
        :key="project.id"
        :project-id="project.id"
        :brand-name="project.name"
        :slug="project.slug"
        :tokens="look.tokens"
        :seeds="look.seeds"
        :version="config.active?.version ?? null"
        :has-draft="isDirty || hasDraft"
      />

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
          :publish-path="canEdit && hasDraft ? `${base}/publish` : undefined"
          @activated="reloadEditor"
        />
      </template>

      <template v-else-if="part === 'people'">
        <ProjectMembersManager
          :project-id="project.id"
          :client-name="project.client?.name"
          :can-manage="canManage"
        />
      </template>

      <GTConfirmDialog
        :open="askDelete"
        :title="t('project.deleteDraft.title')"
        :message="t('project.deleteDraft.body', { version: config?.active?.version ?? '' })"
        :confirm-label="t('project.deleteDraft.action')"
        :cancel-label="t('app.cancel')"
        :close-label="t('app.close')"
        :loading="deleting"
        @confirm="deleteDraft"
        @update:open="askDelete = $event"
      />

      <GTModal
        :open="leavingTo !== null"
        :title="t('project.leave.title')"
        :close-label="t('app.close')"
        @update:open="(v: boolean) => !v && (leavingTo = null)"
      >
        <p class="mt-0">{{ t('project.leave.body') }}</p>
        <div class="flex flex-wrap gap-3">
          <GTButton :loading="saving" @click="leave(true)">{{ t('project.leave.save') }}</GTButton>
          <GTButton variant="secondary" :disabled="saving" @click="leavingTo = null">
            {{ t('project.leave.stay') }}
          </GTButton>
          <GTButton variant="secondary" :disabled="saving" @click="leave(false)">
            {{ t('project.leave.discard') }}
          </GTButton>
        </div>
      </GTModal>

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
