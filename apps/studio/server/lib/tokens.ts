import { PICTURE_NAME, type Picture } from '~~/utils/brand-files'
import { FALLBACK_STACKS, type FallbackKey } from '~~/utils/font-chain'
import { z } from 'zod'
import { MAX_FONT_FILES_TOTAL } from '~~/lib/limits'
import { CSS_COLOR_PATTERN, CSS_LENGTH_PATTERN } from '~~/utils/css-values'

const cssColor = z
  .string()
  .min(1)
  .max(100)
  .regex(CSS_COLOR_PATTERN, 'must be a valid CSS color (hex needs exactly 3, 4, 6 or 8 digits)')

const cssLength = z.string().min(1).max(40).regex(CSS_LENGTH_PATTERN, 'must be a valid CSS length')

// 🔴 Slot-sættet SKAL være identisk med @grundtone/core's resolvede palette
// (createTheme({}).light.colors). Studio er tema-KILDEN for konsumenter der
// kører core — udtrykker Studio færre slots, kan en tenant aldrig sætte dem,
// og de arver tavst stock (blå fokus-ring under røde knapper; #227). Listen
// er ordnet som core's ThemeColors og bundet af tokens-palette-parity.test.ts,
// der fejler ved core-bump hvis paletten driver. Tilføj ALDRIG en slot her
// uden at core har den — rendereren ville emitte et dødt --color-*.
export const COLOR_SLOTS = [
  'primary',
  'primaryLight',
  'primaryDark',
  'onPrimary',
  'secondary',
  'secondaryLight',
  'secondaryDark',
  'success',
  'successLight',
  'successDark',
  'warning',
  'warningLight',
  'warningDark',
  'error',
  'errorLight',
  'errorDark',
  'info',
  'infoLight',
  'infoDark',
  'background',
  'backgroundAlt',
  'surface',
  'surfaceAlt',
  'surfaceRaised',
  'surfaceOverlay',
  'modalBackdrop',
  'text',
  'textSecondary',
  'textTertiary',
  'textInverse',
  'textPlaceholder',
  'textDisabled',
  'borderLight',
  'borderMedium',
  'borderStrong',
  'borderInverse',
  'focus',
  'focusRing',
  'neutral',
  'desk',
  'deskDot',
  'titlebarStripe',
] as const
export type ColorSlot = (typeof COLOR_SLOTS)[number]

const colorGroup = z
  .object(
    Object.fromEntries(COLOR_SLOTS.map((k) => [k, cssColor.optional()])) as Record<
      ColorSlot,
      z.ZodOptional<typeof cssColor>
    >,
  )
  .partial()

// Brand-assets (schema låst m/ [designer] 2026-08-03, forlæg
// redesign-brand-assets.html). Referencer er RELATIVE filnavne resolvet mod
// /k/{key}/ af konsumenten — stramme mønstre så en reference aldrig kan bære
// path-traversal eller absolutte URL'er ind i delivery-laget.
const picture = (kind: Picture) => {
  const name = PICTURE_NAME[kind]
  return z
    .object({
      file: z
        .string()
        .regex(
          new RegExp(`^${name}(?:-[0-9a-f]{16})?\\.(?:svg|png)$`),
          `must be ${name}.svg, ${name}.png or one with a hash`,
        ),
      type: z.enum(['svg', 'png']),
    })
    .strict()
    .optional()
}
const fontFile = z.string().regex(/^fonts\/[a-z0-9-]+\.woff2$/, 'must be fonts/<slug>.woff2')

// v1-listen af kuraterede fonte (OFL, SELF-hostede — aldrig Google Fonts CDN).
export const CURATED_FONTS = [
  'IBM Plex Sans',
  'Inter',
  'Source Sans 3',
  'Work Sans',
  'Manrope',
  'Public Sans',
] as const

export const FONT_WEIGHTS = [400, 500, 600, 700, 800] as const

// Per-familie vægt-katalog for de kuraterede fonte — IBM Plex Sans stopper
// ved 700 (@fontsource shipper ingen 800), resten dækker hele spændet.
// Curated-slot-validering håndhæver kataloget så et publish aldrig kan bede
// om en fil der ikke findes i pakken.
export const CURATED_FONT_WEIGHTS: Record<(typeof CURATED_FONTS)[number], readonly number[]> = {
  'IBM Plex Sans': [400, 500, 600, 700],
  Inter: [400, 500, 600, 700, 800],
  'Source Sans 3': [400, 500, 600, 700, 800],
  'Work Sans': [400, 500, 600, 700, 800],
  Manrope: [400, 500, 600, 700, 800],
  'Public Sans': [400, 500, 600, 700, 800],
}

const fontWeight = z.union([
  z.literal(400),
  z.literal(500),
  z.literal(600),
  z.literal(700),
  z.literal(800),
])

const fallbackKey = z.enum(Object.keys(FALLBACK_STACKS) as [FallbackKey, ...FallbackKey[]])

// Én font-SLOT (Allan-produktretning 2026-08-04: Font 1/overskrift + Font 2/
// brødtekst). Discriminated på source: kurateret = family fra v1-listen,
// filer leveres af os; custom = én .woff2 pr. vægt, files-nøglerne skal
// matche weights. 1-2 fallbacks pr. slot, kuraterede nøgler.
const fontSlot = z
  .discriminatedUnion('source', [
    z
      .object({
        source: z.literal('curated'),
        family: z.enum(CURATED_FONTS),
        weights: z.array(fontWeight).min(1),
        fallbacks: z.array(fallbackKey).min(1).max(2),
      })
      .strict(),
    z
      .object({
        source: z.literal('custom'),
        // 🔴 Ikke bare en laengde. `family` skrives ind i en CSS-streng i
        // `css-renderer.ts`, og renderen fjernede kun apostroffer — et navn
        // der ENDER paa `\` escaper den afsluttende apostrof, og et
        // linjeskift kan indsaette egne CSS-linjer i @font-face-blokken.
        // Maalt 2026-08-11: skemaet slap `a\`, `a\nb`, CRLF og `a;}body{…`
        // igennem uden indsigelse.
        //
        // Allowliste frem for blokliste.
        //
        // 🔴 HVILKET TEGN BAERER: **LF og CR**. Maalt af [sikkerhed] mod en
        // rigtig CSSOM (Blink), med godartet kontrol-input som instrument-
        // bevis: `a<LF>}body{display:none` giver en `CSSStyleRule[body]` i
        // stylesheetet OG destruerer den efterfoelgende regel. Det er ikke en
        // parse-fejl — det er en INDSAT regel.
        //
        // LF/CR er kategori `Cc`, altsaa allerede daekket af `\p{C}`.
        //
        // U+2028/U+2029 er Zl/Zp og IKKE daekket af `\p{C}` — men de er heller
        // ikke CSS-linjeskift: maalt parser de identisk med et godartet navn.
        // De staar her som billig ekstra afvisning, IKKE som vektoren. Vil
        // nogen forenkle: `\p{Zl}\p{Zp}` kan gaa, `\p{C}` kan ikke.
        //
        // `a;}body{display:none` bryder i oevrigt IKKE ud — vaerdien staar inde
        // i en CSS-streng. Den er noget skemaet TILLADER, ikke noget der
        // escaper. Backslash til sidst oedelaegger strengen ("Unclosed
        // string") men injicerer ikke.
        //
        // Kuraterede fonte gaar gennem `z.enum` og er upaavirkede.
        family: z
          .string()
          .min(1)
          .max(100)
          .regex(
            /^[^\p{C}\p{Zl}\p{Zp}\\'"]+$/u,
            'family must not contain control or line/paragraph separators, backslash or quotes',
          ),
        weights: z.array(fontWeight).min(1),
        files: z.record(z.string(), fontFile),
        fallbacks: z.array(fallbackKey).min(1).max(2),
      })
      .strict(),
  ])
  .superRefine((font, ctx) => {
    if (new Set(font.weights).size !== font.weights.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'weights must be unique' })
    }
    if (font.source === 'curated') {
      const available = CURATED_FONT_WEIGHTS[font.family]
      for (const w of font.weights) {
        if (!available.includes(w)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${font.family} does not ship weight ${w}`,
          })
        }
      }
    }
    if (font.source === 'custom') {
      const fileWeights = Object.keys(font.files).sort()
      const weights = font.weights.map(String).sort()
      if (fileWeights.join(',') !== weights.join(',')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'files must have exactly one entry per selected weight',
        })
      }
    }
  })

export type FontSlot = z.infer<typeof fontSlot>

/** Antal fontfiler ét slot bidrager med (kurateret vægt = én fil fra CDN'et). */
export function slotFileCount(slot: FontSlot): number {
  return slot.source === 'custom' ? Object.keys(slot.files).length : slot.weights.length
}

// The cap lives in lib/limits.ts (product limits, independent of any plan or
// payment provider) and is re-exported here so schema consumers have one import site.
export { MAX_FONT_FILES_TOTAL }

const tokensShape = z
  .object({
    colors: colorGroup.optional(),
    assets: z
      .object({
        logo: picture('logo'),
        logoDark: picture('logoDark'),
        favicon: picture('favicon'),
        appIcon: picture('appIcon'),
      })
      .strict()
      .optional(),
    typography: z
      .object({
        fontFamily: z
          .object({
            base: z.string().min(1).max(200).optional(),
            heading: z.string().min(1).max(200).optional(),
            mono: z.string().min(1).max(200).optional(),
          })
          .partial()
          .optional(),
        slots: z
          .object({
            heading: fontSlot.optional(),
            body: fontSlot.optional(),
          })
          .strict()
          .optional(),
      })
      .partial()
      .optional(),
    radius: z
      .object({
        sm: cssLength.optional(),
        md: cssLength.optional(),
        lg: cssLength.optional(),
        xl: cssLength.optional(),
      })
      .partial()
      .optional(),
    spacing: z
      .object({
        sm: cssLength.optional(),
        md: cssLength.optional(),
        lg: cssLength.optional(),
      })
      .partial()
      .optional(),
    // Dark-override layer (decision 2026-07-29: override model, not a full
    // second set). Holds ONLY the tokens that differ in dark mode — v1 scopes
    // that to colors, which is what realistically diverges. Absent/empty dark
    // = the pre-existing single-set behaviour, so old payloads stay valid and
    // old SDKs simply ignore the extra key.
    dark: z.object({ colors: colorGroup.optional() }).strict().optional(),
  })
  .strict()

function capFontFiles(
  tokens: Pick<z.infer<typeof tokensShape>, 'typography'>,
  ctx: z.RefinementCtx,
) {
  const slots = tokens.typography?.slots
  if (!slots) return
  const total = (['heading', 'body'] as const).reduce(
    (sum, key) => sum + (slots[key] ? slotFileCount(slots[key]) : 0),
    0,
  )
  if (total > MAX_FONT_FILES_TOTAL) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `at most ${MAX_FONT_FILES_TOTAL} font files in total across both slots`,
    })
  }
}

export const tokensSchema = tokensShape.superRefine(capFontFiles)

const seed = z.string().regex(/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i, 'Write a colour like #1a2b3c')

/** The one to three colours a whole theme is made from. */
export const seedsSchema = z
  .object({ primary: seed, secondary: seed.optional(), neutral: seed.optional() })
  .strict()

// What a person chose, in place of the finished colours. `colors` and `dark` are
// refused here: Studio makes them itself, whatever the browser worked out.
export const themeDraftSchema = tokensShape
  .omit({ colors: true, dark: true })
  .extend({
    seeds: seedsSchema,
    overrides: z
      .object({
        light: colorGroup.strict().default({}),
        dark: colorGroup.strict().default({}),
      })
      .strict()
      .default({ light: {}, dark: {} }),
  })
  .superRefine(capFontFiles)

export type Tokens = z.infer<typeof tokensSchema>

/**
 * Effective tokens for a mode. Dark = base with dark.colors merged over
 * colors; the `dark` layer itself never leaks into the resolved shape.
 */
export function resolveMode(tokens: Tokens, mode: 'light' | 'dark'): Omit<Tokens, 'dark'> {
  const { dark, ...base } = tokens
  if (mode === 'light' || !dark?.colors || Object.keys(dark.colors).length === 0) return base
  return { ...base, colors: { ...base.colors, ...dark.colors } }
}

export const DEFAULT_TOKENS: Tokens = {
  colors: {
    primary: '#4F46E5',
    primaryLight: '#818CF8',
    primaryDark: '#3730A3',
    onPrimary: '#FFFFFF',
    secondary: '#0EA5E9',
    success: '#10B981',
    warning: '#F59E0B',
    error: '#EF4444',
    info: '#3B82F6',
    background: '#FFFFFF',
    surface: '#F9FAFB',
    surfaceRaised: '#FFFFFF',
    text: '#111827',
    textSecondary: '#4B5563',
    textTertiary: '#9CA3AF',
  },
  typography: {
    fontFamily: {
      base: 'Inter, system-ui, sans-serif',
      heading: 'Inter, system-ui, sans-serif',
      mono: 'JetBrains Mono, monospace',
    },
  },
  radius: {
    sm: '0.25rem',
    md: '0.5rem',
    lg: '0.75rem',
    xl: '1rem',
  },
  spacing: {
    sm: '0.5rem',
    md: '1rem',
    lg: '1.5rem',
  },
}
