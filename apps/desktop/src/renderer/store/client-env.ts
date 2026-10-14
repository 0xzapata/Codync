import type { ClientEnv } from '@core/client-env'
import { MIN_HOST } from '@core/compat'

/** What the desktop window gives the shared stores. */
export const clientEnv: ClientEnv = {
  appVersion: window.codync.appVersion,
  client: 'desktop',
  minHost: MIN_HOST,
  storage: localStorage,
  files: window.codync.files,
}
