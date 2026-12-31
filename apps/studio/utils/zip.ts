// A ZIP file of files that are packed already, as pictures are: they are stored
// as they are. Names have to be plain letters.

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const b of bytes) c = TABLE[(c ^ b) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Numbers of 2 or 4 bytes, the lowest byte first. */
function record(...fields: [size: 2 | 4, value: number][]): Uint8Array<ArrayBuffer> {
  const view = new DataView(new ArrayBuffer(fields.reduce((sum, [size]) => sum + size, 0)))
  let at = 0
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(at, value, true)
    else view.setUint32(at, value, true)
    at += size
  }
  return new Uint8Array(view.buffer)
}

export async function zip(files: { name: string; blob: Blob }[], now = new Date()): Promise<Blob> {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  const body: BlobPart[] = []
  const index: BlobPart[] = []
  let offset = 0
  let indexSize = 0
  for (const { name, blob } of files) {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const title = new TextEncoder().encode(name)
    const about = [
      [2, 20],
      [2, 0],
      [2, 0],
      [2, time],
      [2, date],
      [4, crc32(bytes)],
      [4, bytes.length],
      [4, bytes.length],
      [2, title.length],
      [2, 0],
    ] as [2 | 4, number][]
    const head = record([4, 0x04034b50], ...about)
    const entry = record(
      [4, 0x02014b50],
      [2, 20],
      ...about,
      [2, 0],
      [2, 0],
      [2, 0],
      [4, 0],
      [4, offset],
    )
    body.push(head, title, bytes)
    index.push(entry, title)
    offset += head.length + title.length + bytes.length
    indexSize += entry.length + title.length
  }
  const count = files.length
  const end = record(
    [4, 0x06054b50],
    [2, 0],
    [2, 0],
    [2, count],
    [2, count],
    [4, indexSize],
    [4, offset],
    [2, 0],
  )
  return new Blob([...body, ...index, end], { type: 'application/zip' })
}
