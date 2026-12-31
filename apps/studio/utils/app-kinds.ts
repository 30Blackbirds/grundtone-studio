// The kinds of app a key can belong to. A kind is listed only when everything its
// steps ask for can be had today: WordPress and phone apps come with their packages.

export const APP_KINDS = ['website', 'vue', 'react', 'javascript'] as const

export type AppKind = (typeof APP_KINDS)[number]
