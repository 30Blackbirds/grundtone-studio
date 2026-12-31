<script setup lang="ts">
  import { organization } from '~~/lib/auth-client'
  import { isCurrentNavItem, mainNav } from '~~/lib/main-nav'

  const { t } = useI18n()
  const route = useRoute()
  const { activeOrg, activeSlug, rememberOrg } = useOrgContext()

  // The menu on /dashboard and /account is for the team last visited. The
  // session keeps it on the server; the page keeps it until the session is read
  // again.
  watch(
    () => (route.params.slug ? activeOrg.value?.id : undefined),
    async (organizationId) => {
      if (organizationId && rememberOrg(organizationId)) {
        await organization.setActive({ organizationId })
      }
    },
    { immediate: true },
  )

  // A page with a better title sets its own.
  useHead({
    title: () => {
      const item = mainNav({
        slug: activeSlug.value,
        isMember: true,
        canViewProjects: true,
        canManageOrgMembers: true,
      }).find((i) => isCurrentNavItem(i, route.path))
      const section = route.path === '/account' ? t('account.title') : item && t(item.labelKey)
      return section ? `${section} · ${t('app.name')}` : t('app.name')
    },
  })
</script>

<template>
  <div class="app-shell">
    <GTSkipLink href="#main">{{ t('skip.toContent') }}</GTSkipLink>
    <AppMenuBar />
    <main id="main" class="app-shell__main" tabindex="-1">
      <slot />
    </main>
    <AppFooter />
    <GTToastContainer />
  </div>
</template>
