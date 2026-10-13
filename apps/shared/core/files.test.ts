import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import type { FileSink } from './client-env.ts'
import { FileDownloads } from './file-downloads.ts'
import { decodeFileChunk, FILE_CHUNK_SIZE, saveName } from './files.ts'

test('rejects changed, truncated and oversized chunks and provides portable save suggestions', () => {
  assert.throws(() => decodeFileChunk({ data: '', size: 1 }, 1, 0), /truncated/)
  assert.throws(() => decodeFileChunk({ data: 'AA==', size: 2 }, 1, 0), /Invalid/)
  assert.throws(() => decodeFileChunk({ data: 'A'.repeat(FILE_CHUNK_SIZE * 2), size: 1 }, 1, 0), /Invalid/)
  assert.equal(saveName('CON.txt'), 'file-CON.txt')
  assert.equal(saveName('file:report?.pdf'), 'file_report_.pdf')
  assert.equal(saveName('.hidden'), '.hidden')
})

test('retiring a computer while Save is pending cancels its handle without fetching bytes', async () => {
  let resolve!: (value: string) => void
  const pending = new Promise<string>((done) => { resolve = done })
  const cancelled: string[] = []
  const sink = { begin: () => pending, cancel: async (id: string) => { cancelled.push(id) } } as unknown as FileSink
  const downloads = new FileDownloads(sink, () => {})
  let calls = 0
  const client = { readFile: async () => { calls++; return { data: '', size: 0 } } }
  const task = downloads.save(client as never, 'entry', { id: 'id', name: 'empty', size: 0, sha256: createHash('sha256').digest('hex') })
  downloads.retire()
  resolve('handle')
  await task
  assert.equal(calls, 0)
  assert.deepEqual(cancelled, ['handle'])
  assert.equal(downloads.states.has('id'), false)
})

test('cancelling an outstanding chunk cannot write or commit a late response', async () => {
  let resolve!: (value: { data: string; size: number }) => void
  const pending = new Promise<{ data: string; size: number }>((done) => { resolve = done })
  let writes = 0, commits = 0
  const sink: FileSink = {
    begin: async () => 'handle', cancel: async () => {}, write: async () => { writes++ }, finish: async () => { commits++ },
  }
  const downloads = new FileDownloads(sink, () => {})
  const task = downloads.save({ readFile: () => pending } as never, 'entry', { id: 'id', name: 'empty', size: 0, sha256: createHash('sha256').digest('hex') })
  await new Promise((done) => setImmediate(done))
  downloads.cancel('id')
  resolve({ data: '', size: 0 })
  await task
  assert.equal(writes, 0)
  assert.equal(commits, 0)
  assert.equal(downloads.states.has('id'), false)
})
