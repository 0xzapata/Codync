import type { FileSink } from './client-env.ts'
import { decodeFileChunk, validateSharedFile } from './files.ts'
import type { HostClient } from './host-client.ts'
import type { SharedFile } from './models.ts'

export type DownloadState = { kind: 'downloading'; received: number } | { kind: 'saved' } | { kind: 'failed'; message: string }
interface Job { cancelled: boolean; handle: string | null }

/** Scoped to one computer store; retiring it cannot save a file into another account. */
export class FileDownloads {
  readonly states = new Map<string, DownloadState>()
  private jobs = new Map<string, Job>()
  private retired = false
  private sink: FileSink
  private changed: () => void
  constructor(sink: FileSink, changed: () => void) { this.sink = sink; this.changed = changed }

  cancel(id: string) {
    const job = this.jobs.get(id)
    if (!job) return
    job.cancelled = true
    this.jobs.delete(id)
    this.states.delete(id)
    if (job.handle) void this.sink.cancel(job.handle).catch(console.error)
    this.changed()
  }

  retire() { this.retired = true; for (const id of this.jobs.keys()) this.cancel(id) }

  async save(client: HostClient | null, entryId: string, file: SharedFile) {
    if (this.retired || this.jobs.has(file.id)) return
    const job: Job = { cancelled: false, handle: null }
    const alive = () => !job.cancelled && !this.retired
    this.jobs.set(file.id, job)
    this.states.set(file.id, { kind: 'downloading', received: 0 })
    this.changed()
    try {
      validateSharedFile(file)
      if (!client) throw new Error('Connect to this computer to download the file')
      job.handle = await this.sink.begin(file)
      if (!job.handle || !alive()) return
      let offset = 0
      // The empty file still performs an authenticated read and verifies its digest.
      do {
        const chunk = await client.readFile(entryId, file.id, offset)
        if (!alive()) return
        const bytes = decodeFileChunk(chunk, file.size, offset)
        if (bytes.length) await this.sink.write(job.handle, offset, bytes)
        if (!alive()) return
        offset += bytes.length
        this.states.set(file.id, { kind: 'downloading', received: offset })
        this.changed()
      } while (offset < file.size)
      if (!alive()) return
      await this.sink.finish(job.handle)
      if (alive()) this.states.set(file.id, { kind: 'saved' })
    } catch (error) {
      if (alive()) this.states.set(file.id, { kind: 'failed', message: error instanceof Error ? error.message : String(error) })
    } finally {
      if (job.handle) await this.sink.cancel(job.handle).catch(console.error)
      if (this.jobs.get(file.id) === job) {
        this.jobs.delete(file.id)
        if (this.states.get(file.id)?.kind === 'downloading') this.states.delete(file.id)
        this.changed()
      }
    }
  }
}
