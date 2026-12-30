// Product limits that hold for every deployment, whatever plan or payment
// provider is (or is not) configured. Per-organization quotas (brands,
// projects) are not here: they come from the entitlements provider.

// Locked 2026-08-04: "4 font files in total" across the two font slots (stated
// as files so italic files count too). Kept here as one config constant, not
// spread over validations, so a later change is a single edit. It is shown on
// the pricing page, which is the agreement source, and deliberately not in the
// terms.
export const MAX_FONT_FILES_TOTAL = 4

/** One logo or font file. The browser checks it too, so a file that would be refused is never sent. */
export const MAX_ASSET_BYTES = 512 * 1024

/** Longest name of a brand. */
export const BRAND_NAME_MAX = 120

/** Longest name of a client. */
export const CLIENT_NAME_MAX = 120

/** The note on a published version. */
export const NOTE_MAX = 500

/** Longest name of an API key. */
export const KEY_NAME_MAX = 60
