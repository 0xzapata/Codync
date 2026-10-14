// The URL pieces the channel needs, parsed by hand: React Native's URL class implements little of the WHATWG API.

declare function decodeURIComponent(text: string): string


export interface WebUrl {
  scheme: 'http' | 'https'
  /** Lowercase; an IPv6 address keeps its brackets. */
  host: string
  port: number | null
  /** Without a trailing slash; '' when there is none. */
  path: string
}

// No user info: it never belongs in a computer's address.
const WEB_URL = /^(https?):\/\/(\[[0-9a-f:.]+\]|[a-z0-9._-]+)(?::(\d{1,5}))?(\/[^?#\s]*)?(?:[?#]\S*)?$/i

export function parseWebUrl(text: string): WebUrl | null {
  const m = WEB_URL.exec(text)
  if (!m) return null
  const port = m[3] === undefined ? null : Number(m[3])
  if (port !== null && port > 65535) return null
  return { scheme: m[1]!.toLowerCase() as WebUrl['scheme'], host: m[2]!.toLowerCase(), port, path: (m[4] ?? '').replace(/\/+$/, '') }
}

/** A saved direct address: any http(s) URL with a host. */
export const isDirectUrl = (text: string) => parseWebUrl(text) !== null
/** A cloud base URL: https only. */
export const isCloudUrl = (text: string) => parseWebUrl(text)?.scheme === 'https'

const hostPort = (u: WebUrl) => (u.port === null ? u.host : `${u.host}:${u.port}`)

/** `http://h:p` -> `ws://h:p/channel?v=1` (§7.5 step 1). */
export function directChannelUrl(base: string): string | null {
  const u = parseWebUrl(base)
  return u && `${u.scheme === 'https' ? 'wss' : 'ws'}://${hostPort(u)}/channel?v=1`
}

export interface RelayRequest {
  url: string
  /** What `Codync-Sig` signs: the lowercase host, with the port only when it isn't the default (§5). */
  authority: string
  pathAndQuery: string
}

/** `{cloud}/v1/relay/device/{computerId}?v=1[&pair=<offerId>]` (§7.1). Null unless `cloud` is an https URL. */
export function relayDeviceRequest(cloud: string, computerId: string, offerId?: string): RelayRequest | null {
  const u = parseWebUrl(cloud)
  if (u?.scheme !== 'https') return null
  const pathAndQuery = `${u.path}/v1/relay/device/${computerId}?v=1${offerId ? `&pair=${offerId}` : ''}`
  return { url: `wss://${hostPort(u)}${pathAndQuery}`, authority: u.port === null || u.port === 443 ? u.host : hostPort(u), pathAndQuery }
}

/** The first value of each name, percent-decoded (no `+` to space: the host encodes spaces as %20). Throws on a bad escape. */
export function parseQuery(text: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const pair of text.split('&')) {
    const at = pair.indexOf('=')
    const name = decodeURIComponent(at < 0 ? pair : pair.slice(0, at))
    if (!out.has(name)) out.set(name, at < 0 ? '' : decodeURIComponent(pair.slice(at + 1)))
  }
  return out
}

export interface StreamRequest {
  sub: 'events' | 'term'
  body: Record<string, unknown>
}

/** What HostClient and the setup terminal pass to `stream`: `/events?since=N&client=C` or `/term/<id>`. */
export function streamRequest(path: string): StreamRequest | null {
  try {
    const events = /^\/events\?(.*)$/.exec(path)
    if (events) {
      const q = parseQuery(events[1]!)
      return { sub: 'events', body: { since: Number(q.get('since')) || 0, client: q.get('client') } }
    }
    const term = /^\/term\/([^/?#]+)/.exec(path)
    return term ? { sub: 'term', body: { term: decodeURIComponent(term[1]!) } } : null
  } catch {
    return null
  }
}
