import { marked, Renderer } from 'marked'

// The file is a page of its own on GitHub. In Studio it is a part of a page that
// has a title already, and a relative link would point into Studio.
const renderer = new Renderer()
renderer.heading = ({ tokens, depth }) =>
  depth === 1 ? '' : `<h${depth}>${renderer.parser.parseInline(tokens)}</h${depth}>`
renderer.link = ({ href, tokens }) => {
  const text = renderer.parser.parseInline(tokens)
  return /^https?:/.test(href) ? `<a href="${href}">${text}</a>` : text
}

export const changelogHtml = (markdown: string) => marked.parse(markdown, { renderer })
