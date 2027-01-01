// Product limits that hold for every deployment, whatever plan or payment
// provider is (or is not) configured. Per-organization quotas (brands,
// projects) are not here: they come from the entitlements provider.

/**
 * Font files a brand can have in all, over headings, body text and code. Files and
 * not weights, so every file counts, also those from Studio's own library. A
 * hosting layer that states the number on its price page must follow this.
 */
export const MAX_FONT_FILES_TOTAL = 12

/** One logo or font file. The browser checks it too, so a file that would be refused is never sent. */
export const MAX_ASSET_BYTES = 512 * 1024

/** A TTF or OTF before it is packed for the web. What comes out follows the limit above. */
export const MAX_FONT_SOURCE_BYTES = 4 * 1024 * 1024

/** A picture in a post. It never leaves the browser. */
export const MAX_POST_PICTURE_BYTES = 10 * 1024 * 1024

/** Longest name of a brand. */
export const BRAND_NAME_MAX = 120

/** Longest name of a client. */
export const CLIENT_NAME_MAX = 120

/** The note on a published version. */
export const NOTE_MAX = 500

/** Longest name of an API key. */
export const KEY_NAME_MAX = 60
