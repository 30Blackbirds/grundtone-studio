# @grundtone/saas-client

Puts a theme from [Grundtone Studio](https://github.com/30Blackbirds/grundtone-studio) on a web app:
colours, fonts, corners, spacing and logo, as CSS variables. When someone publishes in Studio, the
app gets the new theme the next time it loads, without a new build.

You need a key for your app and the address of your Studio. Both are under "Apps and keys" for your
brand. The key may be seen by others: it can only read the published theme.

```sh
npm install @grundtone/saas-client
```

## Use it

In any framework, or none, before the app starts:

```ts
import { loadByApiKey } from '@grundtone/saas-client'

loadByApiKey({
  apiKey: 'pk_live_...',
  cdnBase: 'https://studio.example',
}).catch((err) => console.warn(err))
```

In Vue:

```ts
import { grundtone } from '@grundtone/saas-client'

app.use(grundtone, { apiKey: 'pk_live_...', cdnBase: 'https://studio.example' })
```

Then use the variables:

```css
button {
  background: var(--color-primary);
  color: var(--color-on-primary);
  border-radius: var(--radius-md);
  font-family: var(--font-family-base);
}
```

The app never waits for the theme. If it cannot be loaded, the app looks as it does without it.

### Is the app rendered on a server?

Then link the stylesheet in the head instead, as with Nuxt and Next.js. The theme is there from the
first moment, and you do not need this package:

```html
<link rel="stylesheet" href="https://studio.example/k/pk_live_.../tokens.css" />
```

## Options

| Option    | What it does                                                                                                                |
| --------- | --------------------------------------------------------------------------------------------------------------------------- |
| `apiKey`  | The key of your app. Required.                                                                                              |
| `cdnBase` | The address of your Studio, or of the CDN in front of it. Required.                                                         |
| `mode`    | `auto` (default), `light` or `dark`. `auto` follows `data-gt-mode` on `<html>` if it is there, else the visitor's device.   |
| `target`  | An element, to theme only that part of the page.                                                                            |
| `onLoad`  | Called with the published values and the theme when it is on.                                                               |
| `onError` | Called when the theme, or later one of its fonts, cannot be loaded. `loadByApiKey()` also rejects when the theme cannot be. |

## The theme

`loadByApiKey()` gives you the theme, and so does `onLoad`:

```ts
const theme = await loadByApiKey({ apiKey, cdnBase })

theme.setMode('dark') // or 'light' or 'auto', without fetching again
theme.mode // 'light' or 'dark': what shows now
theme.logo // { light, dark }: addresses, or undefined
theme.tokens // the published values
theme.stop() // stops following the device and filling in logos
```

A brand without dark colours looks the same in dark, and its `mode` is then `light`.

## Logo

Mark a picture, and it gets the logo that suits light or dark. The text is yours. A brand without a
logo leaves the picture as it was.

```html
<img data-gt-logo alt="Name of your company" />
```

## Without a build step

Studio serves the same client as a file. It knows its Studio from its own address, and is light
unless you add `data-mode="auto"` or `"dark"`:

```html
<script src="https://studio.example/client/v1.js" data-api-key="pk_live_..."></script>
```

## Licence

[MIT](./LICENSE). You can build it into any app. Studio itself is AGPL-3.0-only.
