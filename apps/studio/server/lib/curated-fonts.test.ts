import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { FONT_LIBRARY, LIBRARY_FAMILIES } from '~~/utils/fonts'
import { curatedFontFiles, readCuratedFont } from './curated-fonts'

describe('curated fonts (self-host via @fontsource)', () => {
  it('every curated family × weight resolves to real woff2 bytes on disk', async () => {
    // Pinner at ALLE kombinationer i det låste v1-katalog faktisk findes i de
    // installerede pakker — en manglende fil skal fejle her, ikke i et publish.
    for (const family of LIBRARY_FAMILIES) {
      for (const weight of FONT_LIBRARY[family].weights) {
        const buf = await readCuratedFont(family, weight)
        expect(buf.subarray(0, 4).toString('ascii'), `${family} ${weight}`).toBe('wOF2')
      }
    }
  })

  it('rejects non-curated families loudly', async () => {
    await expect(readCuratedFont('Comic Sans MS', 400)).rejects.toThrow('Not a curated family')
    await expect(readCuratedFont('toString', 400)).rejects.toThrow('Not a curated family')
  })

  // /legal says so of the whole library, so a font with another licence cannot be added.
  it('has only fonts under the SIL Open Font License', async () => {
    const { resolve } = createRequire(import.meta.url)
    for (const { pkg } of Object.values(FONT_LIBRARY)) {
      const about = await readFile(resolve(`@fontsource/${pkg}/package.json`), 'utf8')
      expect(JSON.parse(about).license, pkg).toBe('OFL-1.1')
    }
  })

  it('derives schema-valid slot-prefixed reference names with the shared slug rule', () => {
    expect(curatedFontFiles('IBM Plex Sans', [400, 700], 'heading')).toEqual([
      { name: 'fonts/heading-ibm-plex-sans-400.woff2', weight: 400 },
      { name: 'fonts/heading-ibm-plex-sans-700.woff2', weight: 700 },
    ])
  })
})
