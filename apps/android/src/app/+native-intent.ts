import { isPairLink } from '../features/pairing/link'
import { appModel } from '../model/app-model'

/**
 * Every URL the system hands the app passes here before Expo Router sees it. A pairing link
 * (`codync[-dev]://pair?...`) is paired right here, once, and the router stays where it is, so it never looks for
 * a `pair` route that would drop the link's secrets into a navigation param. Anything else goes through unchanged.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string | null {
  if (!isPairLink(path, appModel.scheme)) return path
  void appModel.pairFromLink(path)
  return null
}
