import { compress } from 'woff2-encoder'

// Packing a font takes seconds and holds everything else up, so it has a thread of its own.
self.onmessage = async ({ data }: MessageEvent<ArrayBuffer>) => {
  try {
    self.postMessage(await compress(data))
  } catch {
    self.postMessage(null)
  }
}
