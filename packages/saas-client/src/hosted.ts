// The file Studio serves at /client/, for a page without a build step:
//
//   <script src="https://studio.example/client/v1.js" data-api-key="pk_live_..."></script>
//
// Apps use version 1 of it already, so two things differ from the package: it
// knows its Studio from its own address, and it is light unless told otherwise.

import { VERSION, type GrundtoneOptions } from './index'
import { install, load, type LoadOptions, type Theme } from './load'

export { VERSION }

export type HostedOptions = Omit<GrundtoneOptions, 'cdnBase'> & { cdnBase?: string }

// Null in a module, and gone when a function is called later, so it is read at once.
const script =
  typeof document === 'undefined' ? null : (document.currentScript as HTMLScriptElement | null)

/**
 * The Studio this file came from. Empty for a copy on another server, which then
 * asks for the address and does not guess.
 */
const ownStudio =
  /^([^?#]+)\/client\/[^/?#]+(?:[?#].*)?$/.exec(script?.src ?? import.meta.url)?.[1] ?? ''

const withDefaults = (options: HostedOptions): LoadOptions => ({
  ...options,
  cdnBase: options.cdnBase ?? ownStudio,
  mode: options.mode ?? 'light',
})

export const loadByApiKey = (options: HostedOptions): Promise<Theme> => load(withDefaults(options))

export const grundtone = {
  install(_app: unknown, options: HostedOptions): void {
    install(withDefaults(options))
  },
}

if (script?.dataset.apiKey) {
  const { apiKey, cdnBase, mode } = script.dataset
  grundtone.install(null, { apiKey, cdnBase, mode: mode as HostedOptions['mode'] })
}
