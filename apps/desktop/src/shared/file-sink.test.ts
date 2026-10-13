import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FileSink } from '../main/file-sink.ts'
import { FILE_CHUNK_SIZE } from '../../../shared/core/files.ts'

test('verified downloads preserve binary and empty files and replace only on success', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'codync-download-'))
  try {
    for (const data of [Buffer.alloc(0), Buffer.alloc(FILE_CHUNK_SIZE + 11, 255)]) {
      const destination = join(directory, 'output')
      await writeFile(destination, 'original')
      const sink = await FileSink.create(destination, { id: 'id', name: 'file', size: data.length, sha256: createHash('sha256').update(data).digest('hex') }, randomUUID())
      for (let offset = 0; offset < data.length; offset += FILE_CHUNK_SIZE) await sink.write(offset, data.subarray(offset, offset + FILE_CHUNK_SIZE))
      const original = await readFile(destination, 'utf8')
      assert.equal(original, 'original')
      await sink.finish()
      const saved = await readFile(destination)
      assert.deepEqual(saved, data)
      const remaining = await readdir(directory)
      assert.deepEqual(remaining, ['output'])
    }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('cancelled and corrupt downloads preserve existing destinations and remove partial files', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'codync-download-'))
  try {
    const destination = join(directory, 'output')
    await writeFile(destination, 'original')
    for (const corrupt of [false, true]) {
      const sink = await FileSink.create(destination, { id: 'id', name: '.hidden', size: 1, sha256: '0'.repeat(64) }, randomUUID())
      await sink.write(0, new Uint8Array([42]))
      if (corrupt) await assert.rejects(sink.finish(), /integrity/)
      await sink.cancel()
      const original = await readFile(destination, 'utf8')
      assert.equal(original, 'original')
      const remaining = await readdir(directory)
      assert.deepEqual(remaining, ['output'])
    }
  } finally { await rm(directory, { recursive: true, force: true }) }
})
