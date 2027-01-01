import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { compress, decompress } from 'woff2-encoder'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { FontFileError, toWoff2 } from './font-to-woff2'
import { MAX_ASSET_BYTES } from './limits'

// The real packer with a real font. The thread is stood in for here; that the browser
// starts it is checked by hand, in the built app.

const WOFF2 = readFileSync(
  createRequire(import.meta.url).resolve('@fontsource/inter/files/inter-latin-400-normal.woff2'),
)
let ttf: Uint8Array<ArrayBuffer>

const terminate = vi.fn()
class Thread {
  onmessage?: (event: { data: unknown }) => void
  terminate = terminate
  async postMessage(data: ArrayBuffer) {
    const packed = await compress(data).catch(() => null)
    this.onmessage?.({ data: packed })
  }
}
const file = (bytes: BlobPart, name = 'font.ttf') => new File([bytes], name)
const start = async (blob: Blob) => (await blob.slice(0, 4).text()).toString()

describe('toWoff2', () => {
  beforeAll(async () => {
    ttf = new Uint8Array(await decompress(WOFF2))
  })
  beforeEach(() => {
    vi.stubGlobal('Worker', vi.fn(Thread))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    terminate.mockReset()
  })

  it('packs a TTF, and ends the thread', async () => {
    const packed = await toWoff2(file(ttf))
    expect(await start(packed)).toBe('wOF2')
    expect(packed.type).toBe('font/woff2')
    expect(packed.size).toBeLessThan(ttf.length)
    expect(terminate).toHaveBeenCalledOnce()
  })

  it('sends a WOFF2 as it is, without a thread', async () => {
    const own = file(new Uint8Array(WOFF2), 'font.woff2')
    expect(await toWoff2(own)).toBe(own)
    expect(Worker).not.toHaveBeenCalled()
  })

  it('goes by what is in the file, not by its name', async () => {
    expect(await start(await toWoff2(file(ttf, 'font.woff2')))).toBe('wOF2')
    await expect(toWoff2(file('hello', 'font.ttf'))).rejects.toThrow('unsupported_format')
    await expect(toWoff2(file('', 'font.ttf'))).rejects.toThrow('unsupported_format')
    expect(Worker).toHaveBeenCalledOnce()
  })

  it('a broken font is refused like any other file it cannot use', async () => {
    await expect(toWoff2(file(ttf.slice(0, 2000)))).rejects.toThrow(FontFileError)
    expect(terminate).toHaveBeenCalledOnce()
  })

  it('the limit is for the file that is sent, after packing', async () => {
    const big = new Uint8Array(MAX_ASSET_BYTES + 1)
    big.set(WOFF2.subarray(0, 4))
    await expect(toWoff2(file(big))).rejects.toThrow('too_large')
  })
})
