// Builds each example with the package as npm would get it, and looks at it in a
// browser: does the theme show, and does the app work when it cannot be fetched?
//
//   node examples/check.mjs            all of them
//   node examples/check.mjs vue next   only these
//
// README.md says what to install first.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { cp, glob, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { chromium } from 'playwright'

const here = fileURLToPath(new URL('.', import.meta.url))
const client = join(here, '../packages/saas-client')
const KEY = 'pk_live_example'
const PRIMARY = 'rgb(154, 27, 27)'

/** How a built example is served, and whether the theme is in the first page. */
const EXAMPLES = {
  vue: { dist: 'dist' },
  react: { dist: 'dist' },
  svelte: { dist: 'dist' },
  angular: { dist: 'dist' },
  nuxt: { start: ['.output/server/index.mjs'] },
  next: { start: ['node_modules/next/dist/bin/next', 'start'] },
}

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
}
const exec = promisify(execFile)

async function run(cwd, command, ...args) {
  try {
    return (await exec(command, args, { cwd, maxBuffer: 2 ** 26, env })).stdout
  } catch (err) {
    throw new Error(`${command} ${args.join(' ')}\n${err.stdout}\n${err.stderr}`)
  }
}

function serve(answer) {
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname
    const body = await answer(path)
    res.writeHead(body === undefined ? 404 : 200, {
      'content-type': TYPES[extname(path)] ?? 'text/html',
      'access-control-allow-origin': '*',
    })
    res.end(body)
  })
  return new Promise((done) =>
    server.listen(0, '127.0.0.1', () =>
      done({ url: `http://127.0.0.1:${server.address().port}`, stop: () => server.close() }),
    ),
  )
}

/** The files a Studio has for this key. */
const THEME = {
  'tokens.json': JSON.stringify({
    colors: { primary: '#9a1b1b' },
    radius: { md: '13px' },
    assets: { logo: { file: 'logo-1.svg', type: 'svg' } },
  }),
  'tokens.css': ':root { --color-primary: #9a1b1b; --radius-md: 13px; }',
  'logo-1.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"/>',
}
const studio = await serve((path) => THEME[path.split(`/k/${KEY}/`)[1]])
const env = {
  ...process.env,
  NUXT_PUBLIC_GRUNDTONE_API_KEY: KEY,
  NEXT_PUBLIC_GRUNDTONE_API_KEY: KEY,
  NUXT_TELEMETRY_DISABLED: '1',
  NEXT_TELEMETRY_DISABLED: '1',
  NG_CLI_ANALYTICS: 'false',
}

async function build(name, tarball) {
  const app = await mkdtemp(join(tmpdir(), `example-${name}-`))
  await cp(join(here, name), app, { recursive: true })
  for await (const file of glob('**/*.{ts,tsx,vue,json}', { cwd: app })) {
    const text = await readFile(join(app, file), 'utf8')
    await writeFile(
      join(app, file),
      text
        .replaceAll('https://studio.example', studio.url)
        .replaceAll('pk_live_<your-key>', KEY)
        .replace(/("@grundtone\/saas-client": )"[^"]+"/, `$1"file:${tarball}"`),
    )
  }
  await run(app, 'npm', 'install', '--ignore-scripts', '--no-audit', '--no-fund')
  await run(app, 'npm', 'run', 'build')
  return app
}

async function open(name, app) {
  const { dist, start } = EXAMPLES[name]
  if (dist) {
    return serve((path) =>
      readFile(join(app, dist, path === '/' ? 'index.html' : path)).catch(() => undefined),
    )
  }
  const free = await serve(() => '')
  const port = new URL(free.url).port
  await new Promise((done) => {
    free.stop()
    setTimeout(done, 50)
  })
  const child = spawn(process.execPath, start, {
    cwd: app,
    env: { ...env, PORT: port, HOST: '127.0.0.1' },
    stdio: 'ignore',
  })
  const url = `http://127.0.0.1:${port}`
  const until = Date.now() + 20_000
  while (!(await fetch(url).catch(() => null))?.ok) {
    assert(Date.now() < until, `${name} did not start`)
    await new Promise((done) => setTimeout(done, 200))
  }
  return { url, stop: () => child.kill() }
}

const look = (page) =>
  page.locator('button').evaluate((button) => {
    const { backgroundColor, borderRadius } = getComputedStyle(button)
    return { backgroundColor, borderRadius }
  })

async function check(name, tarball, browser) {
  const app = await build(name, tarball)
  const site = await open(name, app)
  const inFirstPage = !EXAMPLES[name].dist
  try {
    const page = await browser.newPage()
    await page.goto(site.url)
    await page.waitForFunction(
      (primary) => getComputedStyle(document.querySelector('button')).backgroundColor === primary,
      PRIMARY,
      { timeout: 5000 },
    )
    assert.equal((await look(page)).borderRadius, '13px')
    if (!inFirstPage) {
      const logo = page.getByAltText('Our company')
      assert.equal(await logo.getAttribute('src'), `${studio.url}/k/${KEY}/logo-1.svg`)
    }

    if (inFirstPage) {
      // No flash: the look is there before any script has run.
      const still = await browser.newPage({ javaScriptEnabled: false })
      await still.goto(site.url)
      assert.equal((await look(still)).backgroundColor, PRIMARY, 'without JavaScript')
    }

    const alone = await browser.newPage()
    const errors = []
    alone.on('pageerror', (err) => errors.push(err.message))
    await alone.route(`${studio.url}/**`, (route) => route.abort())
    await alone.goto(site.url)
    await alone.locator('button').waitFor()
    assert.notEqual((await look(alone)).backgroundColor, PRIMARY, 'the control has no theme')
    assert.deepEqual(errors, [], 'the app works without the theme')
  } finally {
    site.stop()
    await rm(app, { recursive: true, force: true, maxRetries: 3 })
  }
}

const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(EXAMPLES)
const packed = await mkdtemp(join(tmpdir(), 'client-'))
const [{ filename }] = JSON.parse(
  await run(client, 'npm', 'pack', '--json', '--pack-destination', packed),
)
const browser = await chromium.launch()
try {
  for (const name of names) {
    const from = Date.now()
    await check(name, join(packed, filename), browser)
    console.log(`✓ ${name} (${Math.round((Date.now() - from) / 1000)} s)`)
  }
} finally {
  await browser.close()
  studio.stop()
  await rm(packed, { recursive: true, force: true })
}
