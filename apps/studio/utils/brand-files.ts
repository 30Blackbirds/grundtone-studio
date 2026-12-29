/** Address of a brand's logo or font for showing it in Studio, draft first. */
export function brandFileUrl(projectId: string, file: string, revision = 0): string {
  return `/api/projects/${projectId}/assets/${file}?r=${revision}`
}
