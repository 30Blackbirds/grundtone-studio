import { MAX_ASSET_BYTES } from './limits'

// A font as the web uses it. TTF and OTF are packed in the person's own browser, so the
// server never opens a font it was sent: it takes WOFF2 and nothing else.

/** `unsupported_format` and `too_large` are also what the server answers. */
export class FontFileError extends Error {
  constructor(public code: 'unsupported_format' | 'too_large') {
    super(code)
  }
}

// The first four bytes. What the file is called proves nothing.
const WOFF2 = 'wOF2'
const PACKABLE = ['\0\x01\0\0', 'true', 'OTTO']

export async function toWoff2(file: File): Promise<Blob> {
  const data = await file.arrayBuffer()
  const kind = String.fromCharCode(...new Uint8Array(data, 0, Math.min(4, data.byteLength)))
  if (kind !== WOFF2 && !PACKABLE.includes(kind)) throw new FontFileError('unsupported_format')
  const font = kind === WOFF2 ? file : await pack(data)
  if (font.size > MAX_ASSET_BYTES) throw new FontFileError('too_large')
  return font
}

function pack(data: ArrayBuffer): Promise<Blob> {
  const worker = new Worker(new URL('./font-to-woff2.worker.ts', import.meta.url), {
    type: 'module',
  })
  return new Promise<Blob>((resolve, reject) => {
    worker.onmessage = ({ data: packed }: MessageEvent<Uint8Array<ArrayBuffer> | null>) =>
      packed
        ? resolve(new Blob([packed], { type: 'font/woff2' }))
        : reject(new FontFileError('unsupported_format'))
    // The worker itself did not load: the file may be fine.
    worker.onerror = () => reject(new Error('the font packer did not start'))
    worker.postMessage(data, [data])
  }).finally(() => worker.terminate())
}
