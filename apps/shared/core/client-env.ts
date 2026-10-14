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
  /** The events `client` BotSync sends: the host counts only "ios" and "android" as a connected phone and holds its pushes. */
  client: 'desktop' | 'android'
  /** The oldest host this app works with (docs/reference/compatibility.md). */
  minHost: string
  storage: KeyValueStore
  files: FileSink
}
