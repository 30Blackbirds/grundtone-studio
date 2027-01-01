import { defineConfig, type Plugin } from 'vite'
import dts from 'vite-plugin-dts'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { version } from './package.json' with { type: 'json' }

const HOSTED = ['hosted.js', 'hosted.mjs']

/**
 * A SHA-384 hash next to each file Studio serves, so a page can lock its script
 * to one version:
 *
 *   <script src="https://studio.example/client/v1.1.0.js"
 *           integrity="sha384-<what /client/v1.1.0.js.sri says>"
 *           crossorigin="anonymous"></script>
 */
function sriHashes(): Plugin {
  return {
    name: 'sri-hashes',
    closeBundle() {
      for (const file of HOSTED) {
        const path = resolve(import.meta.dirname, 'dist', file)
        const hash = createHash('sha384').update(readFileSync(path)).digest('base64')
        writeFileSync(`${path}.sri`, `sha384-${hash}\n`)
      }
    },
  }
}

// Two builds of the same source. `vite build` makes the npm package, and
// `vite build --mode hosted` the files Studio serves at /client/.
// Both have @grundtone/core inside, so neither needs anything else.
export default defineConfig(({ mode }) => {
  const hosted = mode === 'hosted'
  return {
    plugins: hosted
      ? [sriHashes()]
      : [dts({ rollupTypes: true, compilerOptions: { rootDir: 'src' } })],
    define: { __VERSION__: JSON.stringify(version) },
    build: {
      lib: hosted
        ? {
            entry: resolve(import.meta.dirname, 'src/hosted.ts'),
            name: 'GrundtoneSaasClient',
            fileName: (format) => (format === 'es' ? 'hosted.mjs' : 'hosted.js'),
            formats: ['es', 'umd'],
          }
        : {
            entry: resolve(import.meta.dirname, 'src/index.ts'),
            fileName: 'index',
            formats: ['es'],
          },
      emptyOutDir: !hosted,
      sourcemap: true,
    },
  }
})
