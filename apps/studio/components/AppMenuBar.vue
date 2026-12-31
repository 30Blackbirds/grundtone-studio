<script setup lang="ts">
  import type { OverflowMenuGroup, OverflowMenuItem } from '@grundtone/vue'
  import { signOut, useSession } from '~~/lib/auth-client'
  import { visibleOrgNavItems } from '~~/lib/extensions'
  import { isCurrentNavItem, mainNav } from '~~/lib/main-nav'

  const { t, locale, locales, setLocale } = useI18n()
  const { orgs, activeOrg, activeSlug, canManageOrgMembers, canManageBilling, canViewProjects } =
    useOrgContext()
  const route = useRoute()
  const { billingEnabled, canCreateOrgs } = useFeatures()
  const session = useSession()
  const appConfig = useAppConfig()

  const nav = computed(() =>
    mainNav({
      slug: activeSlug.value,
      isMember: Boolean(activeOrg.value),
      canViewProjects: canViewProjects.value,
      canManageOrgMembers: canManageOrgMembers.value,
    }).map((item) => ({ ...item, current: isCurrentNavItem(item, route.path) })),
  )

  const homePath = computed(() => (activeSlug.value ? `/orgs/${activeSlug.value}` : '/dashboard'))
  const teamName = computed(() => activeOrg.value?.name ?? activeSlug.value ?? '')
  const showNewTeam = ref(false)
  const teamGroups = computed<OverflowMenuGroup[]>(() => [
    {
      items: (orgs.value ?? []).map((o) => ({
        label: o.name,
        value: `/orgs/${o.slug}`,
        current: o.slug === activeSlug.value,
      })),
    },
    ...(canCreateOrgs.value
      ? [{ items: [{ label: t('orgs.new'), value: 'new', icon: 'plus' }] }]
      : []),
  ])
  function onTeam({ value = '' }: OverflowMenuItem) {
    if (value === 'new') showNewTeam.value = true
    else return navigateTo(value)
  }

  const userName = computed(
    () => session.value?.data?.user?.name || session.value?.data?.user?.email || '',
  )

  // Links a layer registered (lib/extensions.ts), e.g. billing. Each has its own
  // gate: the billing role sees Billing without Settings or Activity.
  const extraOrgLinks = computed(() =>
    activeSlug.value
      ? visibleOrgNavItems(appConfig.studio.orgNav, {
          canManageBilling: canManageBilling.value,
          canManageOrgMembers: canManageOrgMembers.value,
          features: { billing: billingEnabled.value },
        })
      : [],
  )

  const accountGroups = computed<OverflowMenuGroup[]>(() => [
    {
      label: session.value?.data?.user?.email,
      items: [{ label: t('account.nav'), value: 'go:/account', icon: 'user' }],
    },
    ...(extraOrgLinks.value.length
      ? [
          {
            label: teamName.value,
            items: extraOrgLinks.value.map((l) => ({
              label: t(l.labelKey),
              value: `go:/orgs/${activeSlug.value}/${l.path}`,
            })),
          },
        ]
      : []),
    {
      label: t('app.language'),
      items: (locales.value as { code: string; name: string }[]).map((l) => ({
        label: l.name,
        value: `lang:${l.code}`,
        current: l.code === locale.value,
      })),
    },
    { items: [{ label: t('app.signOut'), value: 'sign-out', icon: 'log-out' }] },
  ])

  async function onAccount({ value = '' }: OverflowMenuItem) {
    if (value.startsWith('go:')) return navigateTo(value.slice(3))
    if (value.startsWith('lang:')) return setLocale(value.slice(5) as 'da' | 'en')
    await signOut()
    await navigateTo('/login')
  }
</script>

<template>
  <header class="menubar">
    <NuxtLink :to="homePath" class="menubar__home" :aria-label="t('nav.home')">
      <!-- Self-hosted on purpose, never a CDN: see public/brand/VENDORED.md. -->
      <img src="/brand/logo-32x32.png" width="24" height="24" alt="" class="brand-logo" />
    </NuxtLink>

    <GTOverflowMenu
      v-if="(orgs?.length ?? 0) > (canCreateOrgs ? 0 : 1)"
      class="menubar__team"
      :groups="teamGroups"
      align="left"
      @select="onTeam"
    >
      <template #trigger>
        <span class="truncate">{{ teamName }}</span>
        <span class="visually-hidden">, {{ t('orgs.switch') }}</span>
        <GTIcon name="chevron-down" size="sm" />
      </template>
    </GTOverflowMenu>
    <span v-else class="menubar__team menubar__team--only truncate">{{ teamName }}</span>

    <nav class="menubar__nav" :aria-label="t('nav.main')">
      <NuxtLink
        v-for="item in nav"
        :key="item.id"
        :to="item.to"
        class="menubar__link"
        :aria-current="item.current ? 'page' : undefined"
      >
        <GTIcon :name="item.icon" class="menubar__icon" />
        <span>{{ t(item.labelKey) }}</span>
      </NuxtLink>
    </nav>

    <GTOverflowMenu
      v-if="userName"
      class="menubar__account"
      :groups="accountGroups"
      align="right"
      @select="onAccount"
    >
      <template #trigger>
        <GTAvatar :name="userName" size="sm" aria-hidden="true" />
        <span class="menubar__user truncate">{{ userName }}</span>
        <span class="visually-hidden">, {{ t('nav.accountMenu') }}</span>
      </template>
    </GTOverflowMenu>
    <NewTeamModal v-model:open="showNewTeam" />
  </header>
</template>
