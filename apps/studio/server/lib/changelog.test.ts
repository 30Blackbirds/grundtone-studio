import { expect, it } from 'vitest'
import { changelogHtml } from './changelog'

it('leaves the title to the page, and links only to other places', async () => {
  const html = await changelogHtml(
    '# Changelog\n\n## 1.0\n\n- See [the SDK](./packages/sdk.md) and [the site](https://example.com)\n',
  )
  expect(html).not.toContain('<h1')
  expect(html).toContain('<h2>1.0</h2>')
  expect(html).toContain('See the SDK and <a href="https://example.com">the site</a>')
})
