// Packs what npm would get, installs it in an empty app outside the repository,
// and uses it there. Run after `pnpm build`.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const { name, version, devDependencies } = JSON.parse(readFileSync(join(root, 'package.json')))
const app = mkdtempSync(join(tmpdir(), 'client-package-'))
const run = (command, args, cwd = app) => execFileSync(command, args, { cwd, encoding: 'utf8' })

const APP = `
import { createApp } from 'vue'
import { grundtone, loadByApiKey, type Theme } from '${name}'

const options = { apiKey: 'pk_live_x', cdnBase: 'https://studio.example' }
createApp({}).use(grundtone, options)
loadByApiKey({ ...options, mode: 'auto' }).then((theme: Theme) => theme.setMode('dark'))
// @ts-expect-error: there is no address without one
loadByApiKey({ apiKey: 'pk_live_x' })
`

try {
  const [packed] = JSON.parse(run('npm', ['pack', '--json', '--pack-destination', app], root))
  assert.deepEqual(
    packed.files.map((file) => file.path).sort(),
    [
      'CHANGELOG.md',
      'LICENSE',
      'README.md',
      'dist/index.d.ts',
      'dist/index.js',
      'dist/index.js.map',
      'package.json',
    ],
    'the files in the package',
  )

  writeFileSync(join(app, 'package.json'), '{ "private": true, "type": "module" }')
  // An empty .npmrc of its own: no registry but the public one.
  writeFileSync(join(app, '.npmrc'), 'registry=https://registry.npmjs.org/\n')
  const typescript = `typescript@${devDependencies.typescript}`
  run('npm', ['install', '--no-audit', '--no-fund', packed.filename, 'vue@3', typescript])

  const installed = JSON.parse(readFileSync(join(app, 'node_modules', name, 'package.json')))
  assert.equal(installed.dependencies, undefined, 'the package needs no other')

  // It is built into other people's apps, so all of it must be MIT.
  const licence = readFileSync(join(app, 'node_modules', name, 'LICENSE'), 'utf8')
  assert.match(licence, /^MIT License/, 'the licence file')
  assert.equal(installed.license, 'MIT', 'the licence of the package')
  for (const inside of Object.keys(devDependencies).filter((dep) => dep.startsWith('@grundtone'))) {
    const about = JSON.parse(readFileSync(join(root, 'node_modules', inside, 'package.json')))
    assert.equal(about.license, 'MIT', `the licence of ${inside}, which is inside`)
  }

  writeFileSync(join(app, 'app.ts'), APP)
  for (const resolution of [
    ['--module', 'esnext', '--moduleResolution', 'bundler'],
    ['--module', 'nodenext'],
  ]) {
    const args = ['--noEmit', '--strict', '--lib', 'es2022,dom', ...resolution]
    run('npx', ['tsc', ...args, 'app.ts'])
  }

  for (const [kind, code] of [
    ['module', `import { VERSION } from '${name}'; console.log(VERSION)`],
    ['commonjs', `console.log(require('${name}').VERSION)`],
  ]) {
    const said = run('node', [`--input-type=${kind}`, '--eval', code]).trim()
    assert.equal(said, version, `the version from ${kind}`)
  }
  console.log(`✓ ${name} ${version}: installed in an empty app, typed and imported`)
} catch (err) {
  // What tsc and npm have to say is on stdout.
  if (err.stdout) console.error(err.stdout)
  throw err
} finally {
  rmSync(app, { recursive: true, force: true })
}
