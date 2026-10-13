import type { SharedFile } from './models.ts'

/** Synchronous string storage: localStorage on the desktop, a key-value store on Android. */
export interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Where downloaded file chunks go. The desktop app passes `window.codync.files`. */
export interface FileSink {
  begin(file: SharedFile): Promise<string | null>
  write(id: string, offset: number, data: Uint8Array): Promise<void>
  finish(id: string): Promise<void>
  cancel(id: string): Promise<void>
}

/** What each client app gives the stores. */
export interface ClientEnv {
  appVersion: string
  storage: KeyValueStore
  files: FileSink
}
