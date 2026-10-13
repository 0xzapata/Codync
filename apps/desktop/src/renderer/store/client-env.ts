import type { ClientEnv } from '@core/client-env'

/** What the desktop window gives the shared stores. */
export const clientEnv: ClientEnv = {
  appVersion: window.codync.appVersion,
  storage: localStorage,
  files: window.codync.files,
}
