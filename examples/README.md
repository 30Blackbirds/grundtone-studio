# Examples

The smallest app in each framework that gets its look from a brand in Studio.

| Example                                                                  | How it gets the theme                                                        |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| [Vue](./vue), [React](./react), [Svelte](./svelte), [Angular](./angular) | With [`@grundtone/saas-client`](../packages/saas-client), in the entry file. |
| [Nuxt](./nuxt), [Next.js](./next)                                        | With a stylesheet link in the first page, so it has the right look at once.  |

They use the same two functions, and there is no package for each framework. They are plain apps, as
a customer's would be, so they use no Grundtone components.

## Try one

Copy its folder. In the code, put your own key for `pk_live_<your-key>` and the address of your
Studio for `https://studio.example`. Nuxt and Next.js read the key from
`NUXT_PUBLIC_GRUNDTONE_API_KEY` and `NEXT_PUBLIC_GRUNDTONE_API_KEY`. Then `npm install` and
`npm run dev`.

The client is not on npm yet. Until it is, make the package yourself with `npm pack` in
`packages/saas-client` after a build, and install that file.

## The check

`check.mjs` packs the client, installs it in a copy of each example, builds the app and opens it in
a browser with a stand-in for Studio. It looks at the colour and corners of the button and at the
logo, at Nuxt and Next.js without JavaScript, and at each app when the theme cannot be fetched.

```sh
pnpm --filter @grundtone/saas-client build
npm install --prefix examples
npm exec --prefix examples -- playwright install chromium
node examples/check.mjs        # or only some: node examples/check.mjs vue next
```

The guide in Studio shows the same code. A unit test there fails if the two differ.
