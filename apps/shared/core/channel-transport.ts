// The device end of the E2E channel as a HostTransport (spec §6-§7; ChannelTransport*.swift is the reference):
// race the direct addresses, else the relay; handshake; multiplex calls and streams; reconnect by itself until shutdown().
// HostClient, BotSync and BotStore ride on it unchanged. A BotSync `makeTransport` must return one long-lived transport
// (BotSync never shuts a transport down; restartStream() would otherwise leak a socket each time).

import { Backoff } from './backoff.ts'
import { directChannelUrl, isCloudUrl, isDirectUrl, relayDeviceRequest, streamRequest } from './channel-url.ts'
import { ChannelLink, TIMING, type LinkEnd, type LinkRoute, type Timing } from './channel-link.ts'
import type { ChannelSocket, SocketFactory } from './channel-socket.ts'
import { connectionForState, stopError, STOP_MESSAGES, UNREACHABLE, type ChannelState, type Outcome } from './channel-state.ts'
import type { DeviceIdentity } from './device-identity.ts'
import { HostError, type HostTransport } from './host-client.ts'
import type { Computer } from './models.ts'
import { offerId } from './relay-crypto.ts'
import { unb64url } from './relay-encoding.ts'
import { RpcMux } from './rpc-mux.ts'

export interface ChannelTransportOptions {
  /** The pinned computer: its sign key is the only trust anchor. */
  computer: Computer
  identity: DeviceIdentity
  socketFactory: SocketFactory
  /** Pairing mode (§4.1): hello carries `pair`, the only call allowed is `pair`, and the host's `4100` stops the transport. */
  pairingCode?: string
  now?: () => number
  /** For the backoff jitter. */
  random?: () => number
  timing?: Partial<Timing>
}

type Race =
  | { kind: 'connected'; link: ChannelLink }
  /** The pinned key didn't sign the welcome. */
  | { kind: 'end'; end: LinkEnd }
  /** Only unsigned `reject`s answered. */
  | { kind: 'rejected'; end: LinkEnd }
  | { kind: 'none' }

const RETRY: Outcome = { kind: 'retry' }
/** The relay refuses an upgrade with 403 when it no longer knows this device; three retries in a row, as on iOS, before it counts as revoked. */
const MAX_REFUSAL_RETRIES = 3
const offlineError = () => new HostError(0, 'Your computer is offline.')

export class ChannelTransport implements HostTransport {
  /** The pinned computer with the latest merge of the host's own `hello` (§7.5 step 5). */
  computer: Computer
  state: ChannelState = { kind: 'connecting' }
  onStateChange: ((state: ChannelState) => void) | null = null
  onComputerChanged: ((computer: Computer) => void) | null = null
  onLinkChange: (() => void) | null = null

  private readonly o: Required<Pick<ChannelTransportOptions, 'identity' | 'socketFactory' | 'now'>> & ChannelTransportOptions
  private readonly timing: Timing
  private readonly hostSignPub: Uint8Array
  private readonly mux = new RpcMux()
  private readonly links = new Set<ChannelLink>()
  private readonly watchers = new Set<() => void>()
  private link: ChannelLink | null = null
  private started = false
  private closed = false
  private restartRequested = false
  /** Consecutive relay upgrades refused with 403; a finished handshake resets it. */
  private refusals = 0
  private wake: (() => void) | null = null

  constructor(options: ChannelTransportOptions) {
    this.o = { ...options, now: options.now ?? Date.now }
    this.computer = options.computer
    this.timing = { ...TIMING, ...options.timing }
    this.hostSignPub = unb64url(options.computer.signKey)
  }

  /** Starts the connect loop. Idempotent; `call` and `stream` start it too. */
  start() {
    if (this.started || this.closed) return
    this.started = true
    void this.run()
  }

  /** Stops for good: closes the sockets and fails every call and stream. */
  shutdown() {
    if (this.closed) return
    this.closed = true
    this.abortAll()
    this.wake?.()
    this.mux.detach(stopError('closed'))
    if (this.state.kind !== 'stopped') this.setState({ kind: 'stopped', why: 'closed' })
  }

  /** Reconnects from scratch (the app came back to the foreground, the network changed). */
  reconnect() {
    if (this.closed || this.state.kind === 'stopped') return
    if (!this.started) return this.start()
    this.restartRequested = true
    this.abortAll()
    this.wake?.()
  }

  /** Resolves with the state once `done` holds for it, or with the current state after `ms`. */
  whenState(done: (state: ChannelState) => boolean, ms: number): Promise<ChannelState> {
    return new Promise((resolve) => {
      if (done(this.state)) return resolve(this.state)
      let timer: ReturnType<typeof setTimeout> | undefined
      const finish = () => {
        clearTimeout(timer)
        this.watchers.delete(check)
        resolve(this.state)
      }
      const check = () => done(this.state) && finish()
      this.watchers.add(check)
      timer = setTimeout(finish, ms)
    })
  }

  // MARK: HostTransport

  call(method: string, body: unknown, timeoutMs: number): Promise<unknown> {
    const refusal = this.refusal()
    if (refusal) return Promise.reject(refusal)
    this.start()
    return this.mux.call(method, body, timeoutMs)
  }

  /** `/events?since=N&client=C` and `/term/<id>` become subscriptions; each event is one line, as SSE delivers it. */
  stream(path: string, onData: (line: string) => void, onEnd: (error: HostError | null) => void): () => void {
    const request = streamRequest(path)
    const refusal = request ? this.refusal() : new HostError(404, `No stream at ${path}`)
    if (!request || refusal) {
      queueMicrotask(() => onEnd(refusal))
      return () => {}
    }
    this.start()
    return this.mux.stream(request.sub, request.body, onData, onEnd)
  }

  /** Why a call can't even queue: the link is known to be down. A connecting link is waited for. */
  private refusal(): HostError | null {
    const s = this.state
    switch (s.kind) {
      case 'stopped':
        return stopError(s.why, s.message)
      case 'failed':
        return new HostError(0, s.reason)
      case 'hostOffline':
        return offlineError()
      default:
        return null
    }
  }

  // MARK: state

  /** What a store shows for this link; BotSync reads it instead of guessing from failed calls. */
  linkState() {
    return connectionForState(this.state)
  }

  private setState(next: ChannelState) {
    if (JSON.stringify(next) === JSON.stringify(this.state)) return
    this.state = next
    switch (next.kind) {
      case 'failed':
        this.mux.failQueued(new HostError(0, next.reason))
        break
      case 'hostOffline':
        this.mux.failQueued(offlineError())
        break
      case 'stopped':
        this.mux.failQueued(stopError(next.why, next.message))
        break
    }
    this.onStateChange?.(next)
    this.onLinkChange?.()
    for (const check of [...this.watchers]) check()
  }

  // MARK: connect loop (§7.5, §7.6)

  private async run() {
    const backoff = new Backoff(this.o.random)
    while (!this.closed) {
      if (this.state.kind === 'ready' || this.state.kind === 'failed') this.setState({ kind: 'connecting' })
      const started = this.o.now()
      let outcome: Outcome
      try {
        outcome = await this.attempt()
      } catch (error) {
        console.error('channel attempt failed', error)
        this.abortAll()
        outcome = RETRY
      }
      if (this.closed) return
      // A final outcome wins over a reconnect() that a consumer asked for while the link was ending (§7.6: no retry after a revoke).
      if (outcome.kind === 'stop') {
        this.restartRequested = false
        return this.setState(outcome.message ? { kind: 'stopped', why: outcome.why, message: outcome.message } : { kind: 'stopped', why: outcome.why })
      }
      if (this.restartRequested) {
        this.restartRequested = false
        backoff.reset()
        continue
      }
      if (outcome.kind === 'again') {
        backoff.reset()
        continue
      }
      // The relay said the computer is off: keep saying so rather than "can't reach".
      if (this.state.kind !== 'hostOffline') this.setState({ kind: 'failed', reason: outcome.reason ?? UNREACHABLE })
      await this.sleep(backoff.next(this.o.now() - started))
      if (this.restartRequested) {
        this.restartRequested = false
        backoff.reset()
      }
    }
  }

  private sleep(ms: number) {
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.wake = null
        resolve()
      }, ms)
      this.wake = () => {
        clearTimeout(timer)
        this.wake = null
        resolve()
      }
    })
  }

  private async attempt(): Promise<Outcome> {
    const urls = this.computer.urls.flatMap((url) => directChannelUrl(url) ?? [])
    if (urls.length) {
      const race = await this.raceDirect(urls)
      if (this.closed || this.restartRequested) {
        if (race.kind === 'connected') race.link.abort()
        return race.kind === 'end' ? race.end.outcome : RETRY
      }
      switch (race.kind) {
        case 'connected':
          return this.serve(race.link)
        case 'end':
          return race.end.outcome
        case 'rejected': {
          // A plaintext `reject` isn't signed: whatever answers at a saved address can send one. With a relay, ask the pinned
          // computer through it; a pairing (short-lived, user-driven) ends on it; a saved computer keeps retrying.
          if (this.computer.cloud) break
          const { outcome } = race.end
          if (this.o.pairingCode || outcome.kind !== 'stop') return outcome
          return { kind: 'retry', reason: outcome.message ?? STOP_MESSAGES[outcome.why] }
        }
      }
    }
    const cloud = this.computer.cloud
    if (!cloud) return RETRY
    const offer = this.o.pairingCode ? offerId(unb64url(this.o.pairingCode)) : undefined
    const request = relayDeviceRequest(cloud, this.computer.id, offer)
    if (!request) return RETRY
    const header = this.o.identity.signatureHeader('GET', request.authority, request.pathAndQuery, new Uint8Array())
    const link = this.open('relay', this.o.socketFactory(request.url, { 'Codync-Sig': header }), (l) => this.install(l))
    return this.serve(link)
  }

  /** Every direct candidate at once; the first finished handshake within the budget wins (§7.5 step 1). */
  private raceDirect(urls: string[]): Promise<Race> {
    return new Promise((resolve) => {
      const candidates: ChannelLink[] = []
      let decided = false
      let failed = 0
      let rejection: LinkEnd | null = null
      const decide = (race: Race) => {
        if (decided) return
        decided = true
        clearTimeout(timer)
        for (const candidate of candidates) if (race.kind !== 'connected' || race.link !== candidate) candidate.abort()
        resolve(race)
      }
      const timer = setTimeout(() => decide({ kind: 'none' }), this.timing.directBudgetMs)
      for (const url of urls) {
        const link = this.open('direct', this.o.socketFactory(url), (l) => decide({ kind: 'connected', link: l }))
        candidates.push(link)
        void link.done.then((end) => {
          if (decided) return
          if (end.cause === 'identity') return decide({ kind: 'end', end })
          // A reject only fails that address; another may be the real computer.
          if (end.cause === 'reject') rejection ??= end
          if (++failed === urls.length) decide(rejection ? { kind: 'rejected', end: rejection } : { kind: 'none' })
        })
      }
    })
  }

  private open(route: LinkRoute, socket: ChannelSocket, ready: (link: ChannelLink) => void): ChannelLink {
    const link: ChannelLink = new ChannelLink({
      socket,
      route,
      identity: this.o.identity,
      hostSignPub: this.hostSignPub,
      pair: this.o.pairingCode !== undefined,
      now: this.o.now,
      timing: this.timing,
      events: {
        ready: () => ready(link),
        lost: (offline) => this.lost(link, offline),
        inner: (message) => this.link === link && this.mux.handle(message),
        probe: () => this.link === link && this.mux.probe(),
      },
    })
    this.links.add(link)
    void link.done.then(() => this.links.delete(link))
    return link
  }

  private abortAll() {
    for (const link of [...this.links]) link.abort()
  }

  /** Runs one link until it ends. */
  private async serve(link: ChannelLink): Promise<Outcome> {
    this.link = link
    if (link.ready) this.install(link)
    const end = await link.done
    this.link = null
    const outcome = end.httpStatus === 403 ? this.refused() : end.outcome
    // Work in flight learns why the transport stopped, not that the network blinked.
    this.mux.detach(outcome.kind === 'stop' ? stopError(outcome.why, outcome.message) : HostError.unreachable())
    return outcome
  }

  private refused(): Outcome {
    return ++this.refusals <= MAX_REFUSAL_RETRIES ? RETRY : { kind: 'stop', why: 'unauthorized' }
  }

  /** The channel keys are installed (again, after a relay re-handshake). */
  private install(link: ChannelLink) {
    if (this.link !== link) return
    this.refusals = 0
    this.mux.attach((message) => link.sendInner(message))
    this.setState({ kind: 'ready', route: link.route })
    if (!this.o.pairingCode) void this.refreshComputer()
  }

  private lost(link: ChannelLink, offline: { lastSeen: number | null } | null) {
    if (this.link !== link) return
    // Route change or re-handshake: streams end with an error and BotSync resubscribes from its own rev.
    this.mux.detach(offline ? offlineError() : HostError.unreachable())
    if (offline) this.setState({ kind: 'hostOffline', lastSeen: offline.lastSeen })
    else if (this.state.kind === 'ready' || this.state.kind === 'hostOffline') this.setState({ kind: 'connecting' })
  }

  // MARK: inner hello (§7.5 step 5)

  private async refreshComputer() {
    try {
      this.merge(await this.mux.call('hello', null, 20_000))
    } catch {}
  }

  /** The welcome signature already proved the host key. Never takes the cloud's `boxKey`: only this host's own. */
  private merge(hello: unknown) {
    if (typeof hello !== 'object' || hello === null) return
    const h = hello as Record<string, unknown>
    const c = this.computer
    if ((typeof h.computerId === 'string' && h.computerId !== c.id) || (typeof h.signKey === 'string' && h.signKey !== c.signKey)) {
      console.error('hello names another computer')
      return
    }
    const next: Computer = { ...c }
    if (typeof h.name === 'string' && h.name) next.name = h.name
    if (typeof h.boxKey === 'string' && is32Bytes(h.boxKey)) next.boxKey = h.boxKey
    if (Array.isArray(h.urls)) next.urls = h.urls.filter((u): u is string => typeof u === 'string' && isDirectUrl(u))
    next.cloud = typeof h.cloud === 'string' && isCloudUrl(h.cloud) ? h.cloud : null
    if (typeof h.device === 'string') next.device = h.device
    const key = (x: Computer) => JSON.stringify([x.name, x.boxKey ?? null, x.urls, x.cloud ?? null, x.device ?? null])
    if (key(next) === key(c)) return
    this.computer = next
    this.onComputerChanged?.(next)
  }
}

function is32Bytes(text: string) {
  try {
    return unb64url(text).length === 32
  } catch {
    return false
  }
}
