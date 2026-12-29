// First match wins: Edge and Opera also call themselves Chrome, and Chrome
// calls itself Safari.
const BROWSERS: [RegExp, string][] = [
  [/\bEdg(?:e|A|iOS)?\//, 'Edge'],
  [/\bOPR\//, 'Opera'],
  [/\b(?:Firefox|FxiOS)\//, 'Firefox'],
  [/\b(?:Chrome|CriOS)\//, 'Chrome'],
  [/\bSafari\//, 'Safari'],
]
const SYSTEMS: [RegExp, string][] = [
  [/\biPhone\b/, 'iPhone'],
  [/\biPad\b/, 'iPad'],
  [/\bAndroid\b/, 'Android'],
  [/\bWindows\b/, 'Windows'],
  [/\bMac OS X\b|\bMacintosh\b/, 'macOS'],
  [/\bCrOS\b/, 'ChromeOS'],
  [/\bLinux\b/, 'Linux'],
]

/** "Firefox, macOS" from what a browser calls itself, or null when it says neither. */
export function browserLabel(userAgent: string | null): string | null {
  const name = (list: [RegExp, string][]) => list.find(([is]) => is.test(userAgent ?? ''))?.[1]
  return [name(BROWSERS), name(SYSTEMS)].filter(Boolean).join(', ') || null
}
