# @grundtone/saas-client

A version is the same for the package and for the file Studio serves at `/client/v<version>.js`.

## 1.1.0

The first version that is made to be installed from npm.

### Added

- **The brand's fonts are loaded,** and text shows in the next font until they are there.
- **The logo:** a picture marked `<img data-gt-logo alt="…">` gets it, and `theme.logo` has the
  addresses for light and dark.
- **Light and dark can change while the page is open.** `auto` follows the visitor's device and
  `data-gt-mode` on `<html>`, and `theme.setMode()` changes it without fetching again.
- `loadByApiKey()` gives a `theme` with `mode`, `logo`, `tokens`, `setMode()` and `stop()`. `onLoad`
  gets it too, as its second value.
- Loading a second theme on the same element takes over from the first.

### Changed

- **The address of your Studio must be given to the package** as `cdnBase`. Without it you get a
  clear error. No address is built in.
- **The hosted file asks the Studio it came from.** A copy on your own server needs `data-cdn-base`.
- **The package is `auto` unless told otherwise.** The hosted file is still light.
- **A brand without dark colours looks the same in dark.** It got the design system's own dark
  colours for what it had not chosen.
- `onError` is also called for `loadByApiKey()`, which still rejects, and for a font that cannot be
  loaded.
- **The licence is MIT,** so the client can be built into any app. It was AGPL-3.0-only.
- `VERSION` is the real version.
- The package is an ES module only. Node 22 and newer can also `require()` it.

## 1.0.0 to 1.0.2

Hosted files only, all with the same behaviour. They are still served.

## 0.0.1

### Initial scaffold

First buildable bundle of the runtime SDK. Not yet published to a public CDN — serve via the host
studio's `/client/v1.js` until the Bunny.net release pipeline lands.
