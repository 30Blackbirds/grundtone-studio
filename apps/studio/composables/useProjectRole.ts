import { atLeast, type Role } from '~~/utils/roles'

// The caller's role on a brand, as the server decides it (/api/projects/[id]/access).

interface AccessResponse {
  role: Role | null
}

export const useProjectRole = (projectId: Ref<string | null | undefined>) => {
  const { data } = useAsyncData<AccessResponse | null>(
    () => `project-access-${projectId.value ?? 'none'}`,
    async () => {
      if (!projectId.value) return null
      return await ($fetch as (url: string, opts?: unknown) => Promise<AccessResponse>)(
        `/api/projects/${projectId.value}/access`,
        { headers: useRequestHeaders(['cookie']) },
      )
    },
    { default: () => null, watch: [projectId] },
  )

  const role = computed<Role | null>(() => data.value?.role ?? null)

  const can = (min: Role) => computed(() => Boolean(role.value && atLeast(role.value, min)))

  return {
    role,
    canView: can('viewer'),
    canEdit: can('editor'),
    canManage: can('owner'),
  }
}
