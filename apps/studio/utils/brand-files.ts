/** Address of a brand's picture or font for showing it in Studio, draft first. */
export function brandFileUrl(projectId: string, file: string): string {
  return `/api/projects/${projectId}/assets/${file}`
}

/** The pictures a brand can have. */
export const PICTURES = ['logo', 'logoDark', 'favicon', 'appIcon'] as const
export type Picture = (typeof PICTURES)[number]
export type Icon = 'favicon' | 'appIcon'
export interface PictureFile {
  file: string
  type: 'svg' | 'png'
}

/** What the file of each is called, before its hash: `logo-dark-<hash>.svg`. */
export const PICTURE_NAME: Record<Picture, string> = {
  logo: 'logo',
  logoDark: 'logo-dark',
  favicon: 'favicon',
  appIcon: 'app-icon',
}

/** Fewest pixels on each side of an icon that is a PNG. */
export const ICON_MIN: Record<Icon, number> = { favicon: 48, appIcon: 512 }

const INSTEAD: Record<Picture, readonly Picture[]> = {
  logo: [],
  logoDark: ['logo'],
  favicon: ['logo'],
  appIcon: ['favicon', 'logo'],
}

/** The brand's own picture, or the one that is used when it has none. */
export function pictureOf(
  pictures: Partial<Record<Picture, PictureFile>> | undefined,
  kind: Picture,
): PictureFile | undefined {
  for (const name of [kind, ...INSTEAD[kind]]) {
    if (pictures?.[name]) return pictures[name]
  }
}
