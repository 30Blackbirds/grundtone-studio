import type { H3Event } from 'h3'
import * as pdp from './pdp'
import type { PdpVerdict, ProjectAction } from './pdp'
import type { ProjectLink } from './project-link'
import { localAuthorizer } from './local-authorizer'
import { authorizerKind } from './runtime-flags'
import { SERVICE_BRAND_ROLE, SERVICE_TEAM_RELATIONS, type Role } from '../../utils/roles'

// Every access decision in studio goes through this interface. Two
// implementations answer it:
//
//   pdp    the permissions service (pdp.ts, unchanged), today's production
//   local  studio's own Postgres (local-authorizer.ts)
//
// AUTHORIZER picks one per process (runtime-flags.ts). The exports below have
// the names and signatures pdp.ts has always had, so callers changed only their
// import path, and every test that mocks pdp.ts still mocks what runs under
// AUTHORIZER=pdp.

export type { PdpVerdict, ProjectAction } from './pdp'

export interface Authorizer {
  checkProject(event: H3Event, projectId: string, action: ProjectAction): Promise<PdpVerdict>
  checkOrg(event: H3Event, orgId: string, role: Role): Promise<PdpVerdict>
  batchCheckProjects(
    event: H3Event,
    projectIds: string[],
    action: ProjectAction,
  ): Promise<Record<string, PdpVerdict>>
  grantProjectRole(event: H3Event, projectId: string, subject: string, role: Role): Promise<void>
  revokeProjectRole(event: H3Event, projectId: string, subject: string, role: Role): Promise<void>
  grantMachineProjectRole(
    event: H3Event,
    projectId: string,
    keyId: string,
    role: Role,
  ): Promise<void>
  revokeMachineProjectRole(
    event: H3Event,
    projectId: string,
    keyId: string,
    role: Role,
  ): Promise<void>
  /** Makes team roles count on a new brand, and lets its maker edit it. */
  linkProjectToOrg(
    event: H3Event,
    projectId: string,
    orgId: string,
    /** Null when a key made the brand: it gets its own grant. */
    maker: string | null,
  ): Promise<void>
  /** For a deleted brand, also from a job without a request. Fine when the link is gone. */
  removeProjectLink(projectId: string, link: ProjectLink): Promise<void>
}

// The service has its own names for the roles. They are translated here and nowhere else.
//
// Read through the module namespace on every call, not copied at load time: a
// test's partial mock of pdp.ts must only fail on the function it left out.
export const pdpAuthorizer: Authorizer = {
  checkProject: (...a) => pdp.checkProject(...a),
  async checkOrg(event, orgId, role) {
    let answer: PdpVerdict = 'denied'
    for (const relation of SERVICE_TEAM_RELATIONS[role]) {
      const verdict = await pdp.checkOrg(event, orgId, relation)
      if (verdict === 'allowed') return verdict
      if (verdict === 'unavailable') answer = verdict
    }
    return answer
  },
  batchCheckProjects: (...a) => pdp.batchCheckProjects(...a),
  grantProjectRole: (event, projectId, subject, role) =>
    pdp.grantProjectRole(event, projectId, subject, SERVICE_BRAND_ROLE[role]),
  revokeProjectRole: (event, projectId, subject, role) =>
    pdp.revokeProjectRole(event, projectId, subject, SERVICE_BRAND_ROLE[role]),
  grantMachineProjectRole: (event, projectId, subject, role) =>
    pdp.grantMachineProjectRole(event, projectId, subject, SERVICE_BRAND_ROLE[role]),
  revokeMachineProjectRole: (event, projectId, subject, role) =>
    pdp.revokeMachineProjectRole(event, projectId, subject, SERVICE_BRAND_ROLE[role]),
  async linkProjectToOrg(event, projectId, orgId, maker) {
    await pdp.linkProjectToOrg(event, projectId, orgId)
    // The service lets a team's editor only see brands. The maker gets to edit this one.
    if (maker) await pdp.grantProjectRole(event, projectId, maker, SERVICE_BRAND_ROLE.editor)
  },
  removeProjectLink: (...a) => pdp.removeProjectLink(...a),
}

/**
 * The authorizer this process was told to use. Throws RuntimeFlagError when
 * AUTHORIZER is missing or unknown, so a request is refused rather than decided
 * by an authorizer nobody chose (the boot plugin normally stops it earlier).
 */
export function authorizer(): Authorizer {
  return authorizerKind(process.env.AUTHORIZER) === 'local' ? localAuthorizer : pdpAuthorizer
}

export const checkProject: Authorizer['checkProject'] = (...a) => authorizer().checkProject(...a)
export const checkOrg: Authorizer['checkOrg'] = (...a) => authorizer().checkOrg(...a)
export const batchCheckProjects: Authorizer['batchCheckProjects'] = (...a) =>
  authorizer().batchCheckProjects(...a)
export const grantProjectRole: Authorizer['grantProjectRole'] = (...a) =>
  authorizer().grantProjectRole(...a)
export const revokeProjectRole: Authorizer['revokeProjectRole'] = (...a) =>
  authorizer().revokeProjectRole(...a)
export const grantMachineProjectRole: Authorizer['grantMachineProjectRole'] = (...a) =>
  authorizer().grantMachineProjectRole(...a)
export const revokeMachineProjectRole: Authorizer['revokeMachineProjectRole'] = (...a) =>
  authorizer().revokeMachineProjectRole(...a)
export const linkProjectToOrg: Authorizer['linkProjectToOrg'] = (...a) =>
  authorizer().linkProjectToOrg(...a)
export const removeProjectLink: Authorizer['removeProjectLink'] = (...a) =>
  authorizer().removeProjectLink(...a)
