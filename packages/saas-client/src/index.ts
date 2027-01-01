// What an app gets from `npm install @grundtone/saas-client`.
//
//   await loadByApiKey({ apiKey: 'pk_live_...', cdnBase: 'https://studio.example' })
//   app.use(grundtone, { apiKey: 'pk_live_...', cdnBase: 'https://studio.example' })
//
// A page without a build step uses the hosted file instead: see hosted.ts.

import { install, load, type LoadOptions, type Theme } from './load'

export type { Mode, Theme } from './load'
export type { Logo } from './logo'

export interface GrundtoneOptions extends Omit<LoadOptions, 'mode'> {
  /** `auto` follows the visitor's device and is what you get without it. */
  mode?: LoadOptions['mode']
}

declare const __VERSION__: string
export const VERSION: string = __VERSION__

const withDefaults = (options: GrundtoneOptions): LoadOptions => ({
  ...options,
  mode: options.mode ?? 'auto',
})

/** Fetches the published theme and puts it on. Works in any framework, or none. */
export const loadByApiKey = (options: GrundtoneOptions): Promise<Theme> =>
  load(withDefaults(options))

/** For Vue: `app.use(grundtone, { apiKey, cdnBase })`. */
export const grundtone = {
  install(_app: unknown, options: GrundtoneOptions): void {
    install(withDefaults(options))
  },
}
