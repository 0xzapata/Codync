// The host's side of the channel (§6), built in-process from the crypto helpers, for tests only (nothing in the apps imports this).
// No Node imports on purpose: core's tsconfig has no Node types.

import type { ChannelSocket, SocketFactory } from './channel-socket.ts'
import { deviceIdentity, DEVICE_KEY, PUSH_KEY, type SecretStore } from './device-identity.ts'
import { FrameCodec, MAX_DEVICE_TO_HOST, MAX_HOST_TO_DEVICE } from './frame-codec.ts'
import type { Computer } from './models.ts'
import * as rc from './relay-crypto.ts'
import { b64url, unb64url } from './relay-encoding.ts'

declare function setImmediate(callback: () => void): unknown

export { MAX_DEVICE_TO_HOST }

export type Msg = Record<string, any>

export const hostSign = rc.signKey(new Uint8Array(32).fill(9))
export const ID = rc.computerId(hostSign.pub)
export const identity = deviceIdentity(new Uint8Array(32).fill(5), new Uint8Array(32).fill(6))
export const SIGN_KEY = b64url(hostSign.pub)
export const BOX_KEY = b64url(new Uint8Array(32).fill(7))

/** A secret store that already holds `identity`'s seeds, which is the only device the fake host welcomes. */
export function seededSecrets(): SecretStore {
  const map = new Map([[DEVICE_KEY, b64url(new Uint8Array(32).fill(5))], [PUSH_KEY, b64url(new Uint8Array(32).fill(6))]])
  return { get: async (k) => map.get(k) ?? null, set: async (k, v) => void map.set(k, v) }
}

export const computer = (over: Partial<Computer> = {}): Computer => ({ id: ID, name: 'Studio', signKey: SIGN_KEY, boxKey: BOX_KEY, urls: ['http://127.0.0.1:1'], cloud: null, ...over })
// Short, but with room for a busy CI runner: a handshake on a loaded machine can take a few hundred ms.
export const FAST = { directBudgetMs: 600, handshakeMs: 2000 }

export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
export async function until(done: () => boolean, what = 'condition', ms = 3000) {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() >= end) throw new Error(`timed out waiting for ${what}`)
    await pause(4)
  }
}

export class FakeSocket implements ChannelSocket {
  onMessage: ((text: string) => void) | null = null
  onClose: ((code: number, reason: string, httpStatus?: number) => void) | null = null
  closeCode: number | null = null
  dead = false
  private readonly conn: Conn
  constructor(conn: Conn) {
    this.conn = conn
  }
  send(text: string) {
    if (!this.dead) setImmediate(() => this.conn.host.fromDevice(this.conn, text))
  }
  close(code: number) {
    if (this.dead) return
    this.closeCode = code
    this.end(code)
  }
  /** Host side. */
  deliver(text: string) {
    setImmediate(() => !this.dead && this.onMessage?.(text))
  }
  /** Deliveries queued before this close still arrive: `dead` flips in the same tick as the close, behind them. */
  end(code: number) {
    setImmediate(() => {
      this.dead = true
      this.onClose?.(code, '')
    })
  }
}

export class Conn {
  readonly socket = new FakeSocket(this)
  readonly helloes: Msg[] = []
  readonly inner: Msg[] = []
  readonly raw: string[] = []
  codec: FrameCodec | null = null
  readonly subs = new Set<number>()
  readonly host: FakeHost
  readonly url: string
  readonly headers: Record<string, string> | undefined
  constructor(host: FakeHost, url: string, headers?: Record<string, string>) {
    this.host = host
    this.url = url
    this.headers = headers
  }
  get relay() {
    return this.url.startsWith('wss://')
  }
  /** One encrypted inner message to the device. */
  send(message: Msg) {
    for (const frame of this.codec!.seal(JSON.stringify(message))) this.socket.deliver(frame)
  }
  plain(message: Msg) {
    this.socket.deliver(JSON.stringify(message))
  }
  presence(online: boolean, lastSeenAt: number | null = null) {
    this.plain({ t: 'presence', online, lastSeenAt })
  }
  get requests() {
    return this.inner.filter((m) => m.m)
  }
}

export class FakeHost {
  readonly conns: Conn[] = []
  badWelcome = false
  /** Per direct URL: ms before the welcome, or Infinity for never. */
  welcomeDelay: (url: string) => number = () => 0
  /** Answer with a plaintext reject instead of a welcome. */
  rejectWith: ((url: string) => Msg | null) | null = null
  relayPresence = true
  /** The relay says the computer is off from the first presence on. */
  relayOffline = false
  /** Stop answering everything (a silent, half-open link). */
  mute = false
  /** The HTTP status a relay refuses the nth connection's upgrade with (as React Native reports it), or null to accept. */
  refuseWith: ((n: number) => number | null) | null = null
  /** Whether the events subscription's catch-up ends with a `resync` (a store that gets one resubscribes at once). */
  resync = true
  /** Return true to take over an inner message. */
  onInner: ((conn: Conn, msg: Msg) => boolean | void) | null = null

  readonly factory: SocketFactory = (url, headers) => {
    const conn = new Conn(this, url, headers)
    this.conns.push(conn)
    const refused = conn.relay ? this.refuseWith?.(this.conns.length - 1) : null
    if (refused) {
      conn.socket.dead = true
      setImmediate(() => conn.socket.onClose?.(1006, `Expected HTTP 101 response but was '${refused} Refused'`, refused))
    } else if (conn.relay && this.relayPresence) setImmediate(() => (this.relayOffline ? conn.presence(false, 1234) : conn.presence(true)))
    return conn.socket
  }

  fromDevice(conn: Conn, text: string) {
    conn.raw.push(text)
    const wire = JSON.parse(text) as Msg
    if (wire.t === 'hello') {
      conn.helloes.push(wire)
      const reject = this.rejectWith?.(conn.url)
      if (reject) return conn.plain(reject)
      const delay = conn.relay ? 0 : this.welcomeDelay(conn.url)
      if (delay !== Infinity) setTimeout(() => this.welcome(conn, wire), delay)
    } else if (wire.t === 'f') {
      const message = conn.codec!.open(text)
      if (message === null) return
      const msg = JSON.parse(message) as Msg
      conn.inner.push(msg)
      if (!this.mute) this.answer(conn, msg)
    }
  }

  private welcome(conn: Conn, hello: Msg) {
    if (conn.socket.dead) return
    const cid = rc.cidRaw(hostSign.pub)
    const dk = unb64url(hello.dk)
    const ekD = unb64url(hello.ek)
    const n = unb64url(hello.n)
    if (!rc.verify(dk, unb64url(hello.sig), rc.hs1Input(cid, dk, ekD, n))) throw new Error('the hello is not signed by the device key')
    if (hello.dk !== identity.publicKey) throw new Error('the hello comes from another device')
    const eph = rc.boxKey()
    const th = rc.transcriptHash(cid, dk, ekD, n, eph.pub)
    const keys = rc.channelKeys(eph.priv, ekD, th)
    conn.codec = new FrameCodec({ sendKey: keys.h2d, recvKey: keys.d2h, maxSend: MAX_HOST_TO_DEVICE, maxRecv: MAX_DEVICE_TO_HOST })
    conn.plain({ t: 'welcome', v: 1, ek: b64url(eph.pub), sig: b64url(rc.sign(this.badWelcome ? rc.signKey() : hostSign, th)) })
  }

  private answer(conn: Conn, msg: Msg) {
    if (this.onInner?.(conn, msg) === true) return
    if (msg.sub === 'events') {
      conn.subs.add(msg.id)
      conn.send({ id: msg.id, ev: { type: 'hello', hostId: 'h1', computerId: ID, rev: 5, usage: { providers: [] }, screen: null } })
      if (this.resync) conn.send({ id: msg.id, ev: { type: 'resync' } })
    } else if (msg.cancel) {
      if (conn.subs.delete(msg.id)) conn.send({ id: msg.id, end: true })
    } else if (msg.m === 'hello') {
      conn.send({
        id: msg.id,
        ok: {
          hostId: 'h1', computerId: ID, signKey: SIGN_KEY, boxKey: b64url(new Uint8Array(32).fill(8)), name: 'Renamed', version: '2.16.0', os: 'linux',
          device: 'laptop', rev: 5, urls: ['http://10.0.0.9:19222', 'ftp://bad', 'not a url'], cloud: 'http://insecure.example', backends: [],
        },
      })
    } else if (msg.m === 'echo') {
      conn.send({ id: msg.id, ok: msg.b })
    } else if (msg.m === 'usage') {
      conn.send({ id: msg.id, ok: { providers: [] } })
    }
  }
}

/** An `onInner` handler that redeems any pairing code and closes with 4100, as a host does (§4.1). */
export function acceptPairing(name = 'Studio Mac') {
  return (conn: Conn, msg: Msg) => {
    if (msg.m !== 'pair') return
    conn.send({ id: msg.id, ok: { computerId: ID, name } })
    setTimeout(() => conn.socket.end(4100), 5)
    return true
  }
}
