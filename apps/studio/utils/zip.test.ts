import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { zip } from './zip'

let folder: string
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'zip-'))
})
afterEach(() => rmSync(folder, { recursive: true }))

// Python reads it, not this code: it checks each checksum and both lists of files.
it('makes a file other programs can open', async () => {
  const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 31) % 256)
  const file = await zip(
    [
      { name: 'volbeat-square.png', blob: new Blob([bytes]) },
      { name: 'empty.txt', blob: new Blob([]) },
      { name: 'text.txt', blob: new Blob(['Smørrebrød']) },
    ],
    new Date(2026, 11, 31, 10, 20, 30),
  )
  const path = join(folder, 'a.zip')
  writeFileSync(path, Buffer.from(await file.arrayBuffer()))
  const read = `
import sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
print([(i.filename, i.file_size, i.date_time) for i in z.infolist()])
z.extractall(sys.argv[2])`
  expect(execFileSync('python3', ['-I', '-c', read, path, folder]).toString().trim()).toBe(
    "[('volbeat-square.png', 70000, (2026, 12, 31, 10, 20, 30)), " +
      "('empty.txt', 0, (2026, 12, 31, 10, 20, 30)), ('text.txt', 12, (2026, 12, 31, 10, 20, 30))]",
  )
  expect(new Uint8Array(readFileSync(join(folder, 'volbeat-square.png')))).toEqual(bytes)
  expect(readFileSync(join(folder, 'text.txt'), 'utf8')).toBe('Smørrebrød')
})
