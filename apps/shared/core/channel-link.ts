// One socket of the channel (spec §6.2, §6.3, §7.4): the hello/welcome handshake, the frame layer, relay presence, keepalive.
// Direct sockets handshake on their own; a relay socket handshakes every time the relay says the computer came online.
// A link ends once, with the outcome the transport should act on.

import { type ChannelSocket } from './channel-socket.ts'
import { outcomeForClose, outcomeForRefusal, outcomeForReject, type Outcome } from './channel-state.ts'
import type { DeviceHello, DeviceIdentity } from './device-identity.ts'
import { FrameCodec, FrameError } from './frame-codec.ts'
import { HostError } from './host-client.ts'
import { unb64url } from './relay-encoding.ts'

export type LinkRoute = 'direct' | 'relay'

/** Every duration the channel waits on; tests shorten them. */
export interface Timing {
  /** The first completed direct handshake within this wins; else the relay. */
  directBudgetMs: number
  /** No `welcome` this long after our `hello`: give up on the socket. */
  handshakeMs: number
  /** Direct: check (and probe an idle channel) this often, dead after `directDeadMs` of silence. */
  directPingMs: number
  directDeadMs: number
  /** Relay: send `{"t":"ping"}` this often, dead after `relayDeadMs` of silence. */
  relayPingMs: number
  relayDeadMs: number
}

export const TIMING: Timing = {
  directBudgetMs: 1500,
  handshakeMs: 10_000,
  directPingMs: 15_000,
  directDeadMs: 45_000,
  relayPingMs: 30_000,
  relayDeadMs: 75_000,
}

/**
 * `identity`: the pinned host key signed something else, so it is not our computer (final).
 * `reject`: the host's plaintext `reject`, which nothing signs. `other`: a close, a timeout, a protocol error.
 * `httpStatus`: the server refused the upgrade (see `ChannelSocket.onClose`).
 */
export interface LinkEnd {
  outcome: Outcome
  cause: 'identity' | 'reject' | 'other'
  httpStatus?: number
}

export interface LinkEvents {
  /** Channel keys are installed. A relay link fires this again after each re-handshake. */
  ready(): void
  /** The keys are gone but the socket stays: `offline` when the relay says the computer left, else a re-handshake follows. */
  lost(offline: { lastSeen: number | null } | null): void
  /** One decrypted inner message. */
  inner(message: string): void
  /** A direct channel has been quiet for a while: ask the host something cheap. */
  probe(): void
}

export interface LinkOptions {
  socket: ChannelSocket
  route: LinkRoute
  identity: DeviceIdentity
  hostSignPub: Uint8Array
  /** Pairing mode (§4.1): `hello.pair`, and a `4100` ends the transport. */
  pair: boolean
  now: () => number
  timing: Timing
  events: LinkEvents
}

/** The longest plaintext message taken before authentication (§7.6, as the 1 MiB socket cap on iOS), in UTF-16 units. Encrypted frames are bounded by frame-codec.ts. */
export const MAX_TEXT = 1024 * 1024
/** base64url of a 32-byte X25519 key and of a 64-byte Ed25519 signature. */
const EK_LENGTH = 43
const SIG_LENGTH = 86

/** How long a rejected socket may wait for the host's own close before this side closes it. */
const REJECT_LINGER_MS = 1000
const other = (outcome: Outcome): LinkEnd => ({ outcome, cause: 'other' })
const PROTOCOL = other({ kind: 'retry', reason: 'Protocol error' })

export class ChannelLink {
  readonly route: LinkRoute
  readonly done: Promise<LinkEnd>
  private readonly o: LinkOptions
  private resolveDone!: (end: LinkEnd) => void
  private codec: FrameCodec | null = null
  private pending: DeviceHello | null = null
  private ended = false
  private lastReceived: number
  private handshakeTimer: ReturnType<typeof setTimeout> | undefined
  private beatTimer: ReturnType<typeof setTimeout> | undefined

  constructor(options: LinkOptions) {
    this.o = options
    this.route = options.route
    this.lastReceived = options.now()
    this.done = new Promise((resolve) => (this.resolveDone = resolve))
    options.socket.onMessage = (text) => this.receive(text)
    options.socket.onClose = (code, _reason, httpStatus) => this.finish(this.closeEnd(code, httpStatus), null)
    if (options.route === 'direct') this.startHandshake()
    this.scheduleBeat()
  }

  get ready() {
    return this.codec !== null
  }

  /** Ends this link now (shutdown, a lost race, a reconnect request). */
  abort() {
    this.finish(other({ kind: 'retry' }), 1000)
  }

  /** Seals one inner message and sends its frames. Throws a HostError. */
  sendInner(message: string) {
    if (!this.codec || this.ended) throw HostError.unreachable()
    let frames: string[]
    try {
      frames = this.codec.seal(message)
    } catch (error) {
      if (error instanceof FrameError && error.kind === 'tooLarge') throw new HostError(413, 'That is too large to send to your computer.')
      // The send counter is spent (§3.5): replace the channel.
      this.finish(other({ kind: 'again' }), 4011)
      throw HostError.unreachable()
    }
    for (const frame of frames) this.write(frame)
  }

  private write(text: string) {
    try {
      this.o.socket.send(text)
    } catch {
      this.finish(other({ kind: 'retry' }), 1011)
      throw HostError.unreachable()
    }
  }

  private closeEnd(code: number, httpStatus?: number): LinkEnd {
    if (httpStatus !== undefined) return { ...other(outcomeForRefusal(httpStatus)), httpStatus }
    if (this.o.pair && code === 4100) return other({ kind: 'stop', why: 'closed', message: 'Paired.' })
    return other(outcomeForClose(code))
  }

  private finish(end: LinkEnd, closeCode: number | null) {
    if (this.ended) return
    this.ended = true
    clearTimeout(this.handshakeTimer)
    clearTimeout(this.beatTimer)
    this.o.socket.onMessage = null
    this.o.socket.onClose = null
    if (closeCode !== null) this.o.socket.close(closeCode)
    this.resolveDone(end)
  }

  // MARK: handshake (§6.2)

  private startHandshake() {
    const hello = this.o.identity.hello(this.o.hostSignPub, this.o.pair)
    this.pending = hello
    clearTimeout(this.handshakeTimer)
    this.handshakeTimer = setTimeout(() => this.finish(other({ kind: 'retry' }), 1000), this.o.timing.handshakeMs)
    try {
      this.o.socket.send(JSON.stringify(hello.hello))
    } catch {
      this.finish(other({ kind: 'retry' }), 1011)
    }
  }

  private drop(offline: { lastSeen: number | null } | null) {
    this.codec = null
    this.pending = null
    clearTimeout(this.handshakeTimer)
    this.o.events.lost(offline)
  }

  private welcome(wire: Record<string, unknown>) {
    const hello = this.pending
    const { ek, sig } = wire
    try {
      if (!hello || typeof ek !== 'string' || typeof sig !== 'string') throw new Error('unexpected welcome')
      if (ek.length !== EK_LENGTH || sig.length !== SIG_LENGTH) throw new Error('welcome fields of the wrong size')
      unb64url(ek)
      unb64url(sig)
    } catch {
      return this.finish(PROTOCOL, 4002)
    }
    this.pending = null
    clearTimeout(this.handshakeTimer)
    try {
      this.codec = FrameCodec.device(hello!.finish({ ek: ek as string, sig: sig as string }))
    } catch {
      // The pinned host key didn't sign it: not our computer. Never retry another path for the same key.
      return this.finish({ outcome: { kind: 'stop', why: 'identityChanged' }, cause: 'identity' }, 4001)
    }
    this.o.events.ready()
  }

  // MARK: incoming

  private receive(text: string) {
    // Before JSON.parse: whatever answers at a saved address can send this unauthenticated.
    if (text.length > MAX_TEXT) return this.finish(PROTOCOL, 4002)
    this.lastReceived = this.o.now()
    let wire: Record<string, unknown>
    try {
      const parsed: unknown = JSON.parse(text)
      if (typeof parsed !== 'object' || parsed === null) return
      wire = parsed as Record<string, unknown>
    } catch {
      return
    }
    switch (wire.t) {
      case 'presence':
        if (wire.online === true) {
          // The computer (re)joined: any earlier channel is gone, start a fresh handshake.
          this.drop(null)
          this.startHandshake()
        } else {
          this.drop({ lastSeen: typeof wire.lastSeenAt === 'number' ? wire.lastSeenAt : null })
        }
        return
      case 'welcome':
        return this.welcome(wire)
      case 'reject': {
        const message = typeof wire.message === 'string' && wire.message ? wire.message : undefined
        const outcome = outcomeForReject(wire.code, wire.message) ?? { kind: 'retry', reason: message }
        // The host closes right behind its reject, with the code that says why (4003 revoked, ...): give that frame time to
        // arrive before hanging up from this side. The outcome is already decided.
        this.finish({ outcome, cause: 'reject' }, null)
        const { socket } = this.o
        setTimeout(() => socket.close(1000), REJECT_LINGER_MS)
        return
      }
      case 'f':
        return this.frame(text)
    }
  }

  private frame(text: string) {
    if (!this.codec) return this.finish(PROTOCOL, 4002)
    let message: string | null
    try {
      message = this.codec.open(text)
    } catch (error) {
      const kind = error instanceof FrameError ? error.kind : 'protocol'
      if (kind === 'rekey') return this.finish(other({ kind: 'again' }), 4011)
      if (kind === 'tooLarge') return this.finish(other({ kind: 'retry', reason: 'Message too large' }), 4013)
      return this.finish(PROTOCOL, 4002)
    }
    if (message !== null) this.o.events.inner(message)
  }

  // MARK: keepalive (§7.6)

  private scheduleBeat() {
    const { route, pair, timing, now, socket } = this.o
    // JS never sees WebSocket ping frames, so the host's 15 s pings can't count as traffic: a quiet direct channel is probed
    // with a cheap call instead (see RpcMux.probe). A pairing channel lives 120 s and the host answers only `pair`: no probe.
    if (route === 'direct' && pair) return
    const every = route === 'relay' ? timing.relayPingMs : timing.directPingMs
    const dead = route === 'relay' ? timing.relayDeadMs : timing.directDeadMs
    this.beatTimer = setTimeout(() => {
      if (this.ended) return
      const silent = now() - this.lastReceived
      // A half-open socket may never report its close: end the attempt here, don't wait for it.
      if (silent > dead) return this.finish(other({ kind: 'retry' }), 1011)
      if (route === 'relay') {
        try {
          socket.send('{"t":"ping"}')
        } catch {}
      } else if (this.codec && silent >= every / 2) {
        this.o.events.probe()
      }
      this.scheduleBeat()
    }, every)
  }
}
