# @grundtone-studio/brand-fonts

How a published theme names its fonts. Studio writes `tokens.css` with it, and the JavaScript client
adds the same fonts in the browser, so an app gets the same text from either. No dependencies.

[MIT](./LICENSE), because the client has it inside.

- `FONT_SLOTS` and `SLOT_FAMILY`: the three kinds of text, and the token each one sets.
- `fontFileName(family, weight, slot)`: the file under `/k/{key}/`.
- `fontChain(family, fallbacks)`: the font and what the page falls back to, as CSS.
- `cssFamilyName(family)`: the name as it may stand in a CSS string.
