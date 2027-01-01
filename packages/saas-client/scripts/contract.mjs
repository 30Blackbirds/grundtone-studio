// Keeps the hosted files of this version where Studio serves them from for good.
// Run after `pnpm build`. Then set SDK_CONTRACT_VERSION in
// apps/studio/utils/sdk-contract.ts to the same version.
import { copyFileSync, readFileSync } from 'node:fs'

const here = (path) => new URL(path, import.meta.url)
const { version } = JSON.parse(readFileSync(here('../package.json'), 'utf8'))
for (const ext of ['js', 'mjs', 'js.map', 'mjs.map', 'js.sri', 'mjs.sri']) {
  copyFileSync(
    here(`../dist/hosted.${ext}`),
    here(`../../../apps/studio/sdk-contract/v${version}.${ext}`),
  )
}
console.log(`v${version}: 6 files in apps/studio/sdk-contract/`)
