// ChannelTransport against an in-process fake host: the host's side of §6 built here from the crypto helpers.

import assert from 'node:assert/strict'
import { after, describe, test } from 'node:test'
import { MAX_TEXT } from './channel-link.ts'
import { ChannelTransport, type ChannelTransportOptions } from './channel-transport.ts'
import type { ChannelSocket, SocketFactory } from './channel-socket.ts'
import type { ChannelState } from './channel-state.ts'
import { connectionForState } from './channel-state.ts'
import { deviceIdentity, loadDeviceIdentity } from './device-identity.ts'
import { FrameCodec, MAX_DEVICE_TO_HOST, MAX_HOST_TO_DEVICE } from './frame-codec.ts'
import { HostClient, HostError, type HostEvent } from './host-client.ts'
import { connect, pair } from './host-connector.ts'
import type { Computer } from './models.ts'
import * as rc from './relay-crypto.ts'
import { b64url, unb64url } from './relay-encoding.ts'

type Msg = Record<string, any>

const hostSign = rc.signKey(new Uint8Array(32).fill(9))
const ID = rc.computerId(hostSign.pub)
const identity = deviceIdentity(new Uint8Array(32).fill(5), new Uint8Array(32).fill(6))
const SIGN_KEY = b64url(hostSign.pub)
const BOX_KEY = b64url(new Uint8Array(32).fill(7))

const computer = (over: Partial<Computer> = {}): Computer => ({ id: ID, name: 'Studio', signKey: SIGN_KEY, boxKey: BOX_KEY, urls: ['http://127.0.0.1:1'], cloud: null, ...over })
const FAST = { directBudgetMs: 150, handshakeMs: 400 }

async function until(done: () => boolean, what = 'condition', ms = 3000) {
  const end = Date.now() + ms
  while (!done()) {
    assert.ok(Date.now() < end, `timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 4))
  }
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

class FakeSocket implements ChannelSocket {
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
  end(code: number) {
    this.dead = true
    setImmediate(() => this.onClose?.(code, ''))
  }
}

class Conn {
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

class FakeHost {
  readonly conns: Conn[] = []
  badWelcome = false
  /** Per direct URL: ms before the welcome, or Infinity for never. */
  welcomeDelay: (url: string) => number = () => 0
  /** Answer with a plaintext reject instead of a welcome. */
  rejectWith: ((url: string) => Msg | null) | null = null
  relayPresence = true
  /** Stop answering everything (a silent, half-open link). */
  mute = false
  /** The HTTP status a relay refuses the nth connection's upgrade with (as React Native reports it), or null to accept. */
  refuseWith: ((n: number) => number | null) | null = null
  /** Return true to take over an inner message. */
  onInner: ((conn: Conn, msg: Msg) => boolean | void) | null = null

  readonly factory: SocketFactory = (url, headers) => {
    const conn = new Conn(this, url, headers)
    this.conns.push(conn)
    const refused = conn.relay ? this.refuseWith?.(this.conns.length - 1) : null
    if (refused) {
      conn.socket.dead = true
      setImmediate(() => conn.socket.onClose?.(1006, `Expected HTTP 101 response but was '${refused} Refused'`, refused))
    } else if (conn.relay && this.relayPresence) setImmediate(() => conn.presence(true))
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
    assert.ok(rc.verify(dk, unb64url(hello.sig), rc.hs1Input(cid, dk, ekD, n)), 'the hello is signed by the device key')
    assert.equal(hello.dk, identity.publicKey)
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
      conn.send({ id: msg.id, ev: { type: 'resync' } })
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

const transports: ChannelTransport[] = []
function transportFor(host: FakeHost, over: Partial<ChannelTransportOptions> = {}) {
  const t = new ChannelTransport({ computer: computer(), identity, socketFactory: host.factory, random: () => 0, timing: FAST, ...over })
  transports.push(t)
  return t
}
after(() => transports.forEach((t) => t.shutdown()))

describe('handshake and RPC', () => {
  test('connects direct, round-trips a call and merges the inner hello', async () => {
    const host = new FakeHost()
    const t = transportFor(host)
    const states: string[] = []
    t.onStateChange = (s) => states.push(s.kind)
    const merged: Computer[] = []
    t.onComputerChanged = (c) => merged.push(c)

    assert.deepEqual(await t.call('echo', { a: 1 }, 2000), { a: 1 })
    assert.equal(host.conns[0]!.url, 'ws://127.0.0.1:1/channel?v=1')
    assert.deepEqual(t.state, { kind: 'ready', route: 'direct' })
    assert.deepEqual(host.conns[0]!.requests[0], { id: 1, m: 'echo', b: { a: 1 } })

    await until(() => merged.length === 1, 'the inner hello merge')
    assert.deepEqual(merged[0], computer({
      name: 'Renamed', boxKey: b64url(new Uint8Array(32).fill(8)), urls: ['http://10.0.0.9:19222'], cloud: null, device: 'laptop',
    }))
    assert.equal(t.computer, merged[0])
    assert.deepEqual(states, ['ready'])
  })

  test('ids are unique, null bodies are sent as null and the host error carries its status', async () => {
    const host = new FakeHost()
    host.onInner = (conn, msg) => {
      if (msg.m !== 'boom') return
      conn.send({ id: msg.id, err: { status: 403, message: 'Nope' } })
      return true
    }
    const t = transportFor(host)
    const [a, b] = await Promise.all([t.call('echo', undefined, 2000), t.call('echo', 7, 2000)])
    assert.equal(a, null)
    assert.equal(b, 7)
    await assert.rejects(t.call('boom', {}, 2000), (e: HostError) => e.status === 403 && e.message === 'Nope')
    const ids = host.conns[0]!.requests.map((m) => m.id)
    assert.equal(new Set(ids).size, ids.length)
  })

  test('a call that gets no answer times out and is cancelled on the host', async () => {
    const host = new FakeHost()
    host.onInner = (_c, msg) => msg.m === 'silent' || undefined
    const t = transportFor(host)
    await t.call('echo', null, 2000)
    await assert.rejects(t.call('silent', null, 60), (e: HostError) => e.status === 0)
    await until(() => host.conns[0]!.inner.some((m) => m.cancel), 'the cancel')
  })

  test('a message over the 1 MiB limit is refused without closing the channel', async () => {
    const host = new FakeHost()
    const t = transportFor(host)
    await t.call('echo', 1, 2000)
    await assert.rejects(t.call('echo', 'x'.repeat(MAX_DEVICE_TO_HOST + 10), 2000), (e: HostError) => e.status === 413)
    assert.equal(host.conns[0]!.socket.closeCode, null)
    assert.equal(await t.call('echo', 2, 2000), 2)
  })

  test('the 33rd call in flight queues instead of failing', async () => {
    const host = new FakeHost()
    host.onInner = (_c, msg) => msg.m === 'slow' || undefined
    const t = transportFor(host)
    const calls = Array.from({ length: 33 }, (_, i) => t.call('slow', i, 5000))
    const slow = () => host.conns[0]!.requests.filter((m) => m.m === 'slow')
    await until(() => slow().length === 32, '32 requests')
    await pause(60)
    assert.equal(slow().length, 32, 'the 33rd waits')
    const conn = host.conns[0]!
    conn.send({ id: slow()[0]!.id, ok: 'first' })
    await until(() => slow().length === 33, 'the 33rd to go out')
    for (const m of slow().slice(1)) conn.send({ id: m.id, ok: m.b })
    const results = await Promise.all(calls)
    assert.equal(results[0], 'first')
    assert.deepEqual(results.slice(1), Array.from({ length: 32 }, (_, i) => i + 1))
  })
})

describe('events', () => {
  test('a subscription delivers one line per event, as SSE would, through HostClient', async () => {
    const host = new FakeHost()
    const t = transportFor(host)
    const client = new HostClient(t)
    assert.equal((await client.hello()).version, '2.16.0')
    const events: HostEvent[] = []
    let ended: HostError | null | 'open' = 'open'
    const stop = client.events(7, 'android', (e) => events.push(e), (e) => (ended = e))
    await until(() => events.length === 2, 'two events')
    assert.deepEqual(events.map((e) => e.type), ['hello', 'resync'])
    assert.deepEqual(host.conns[0]!.inner.find((m) => m.sub), { id: host.conns[0]!.inner.find((m) => m.sub)!.id, sub: 'events', b: { since: 7, client: 'android' } })
    stop()
    await until(() => host.conns[0]!.inner.some((m) => m.cancel), 'the cancel')
    await pause(20)
    assert.equal(ended, 'open', 'cancelling does not call onEnd')
  })

  test('raw lines equal the event JSON and `end` closes the stream', async () => {
    const host = new FakeHost()
    host.onInner = (conn, msg) => {
      if (msg.sub !== 'term') return
      conn.send({ id: msg.id, ev: { type: 'output', data: 'aGk=' } })
      conn.send({ id: msg.id, end: true })
      return true
    }
    const t = transportFor(host)
    const lines: string[] = []
    const ends: (HostError | null)[] = []
    t.stream('/term/t1', (l) => lines.push(l), (e) => ends.push(e))
    await until(() => ends.length === 1, 'end')
    assert.deepEqual(lines, ['{"type":"output","data":"aGk="}'])
    assert.equal(host.conns[0]!.inner.find((m) => m.sub === 'term')!.b.term, 't1')
  })

  test('more than 4 streams queue the extras', async () => {
    const host = new FakeHost()
    host.onInner = (_c, msg) => msg.sub === 'term' || undefined
    const t = transportFor(host)
    const stops = Array.from({ length: 5 }, (_, i) => t.stream(`/term/t${i}`, () => {}, () => {}))
    const subs = () => host.conns[0]!.inner.filter((m) => m.sub)
    await until(() => subs().length === 4, '4 subscriptions')
    await pause(40)
    assert.equal(subs().length, 4)
    stops[0]!()
    await until(() => subs().length === 5, 'the 5th after a cancel')
  })

  test('a stream path it cannot map ends with an error', async () => {
    const t = transportFor(new FakeHost())
    const end = await new Promise<HostError | null>((resolve) => t.stream('/nothing', () => {}, resolve))
    assert.equal(end?.status, 404)
  })
})

describe('failures', () => {
  test('a frame with the wrong counter closes the socket with 4002, then it reconnects', async () => {
    const host = new FakeHost()
    const t = transportFor(host)
    await t.call('echo', 1, 2000)
    const first = host.conns[0]!
    const events: (HostError | null)[] = []
    t.stream('/term/t1', () => {}, (e) => events.push(e))
    first.plain({ t: 'f', c: 99, d: 'AAAA' })
    await until(() => first.socket.closeCode === 4002, 'close 4002')
    await until(() => host.conns.length === 2 && t.state.kind === 'ready', 'the new channel')
    assert.equal(events.length, 1, 'the open stream ended so the store can resubscribe')
    assert.equal(events[0]?.status, 0)
    assert.equal(await t.call('echo', 2, 2000), 2)
  })

  test('a frame that does not decrypt closes with 4002', async () => {
    const host = new FakeHost()
    const t = transportFor(host)
    await t.call('echo', 1, 2000)
    host.conns[0]!.plain({ t: 'f', c: 0, d: b64url(new Uint8Array(40)) })
    await until(() => host.conns[0]!.socket.closeCode === 4002, 'close 4002')
  })

  test('a welcome signed by another key stops with identityChanged and never retries', async () => {
    const host = new FakeHost()
    host.badWelcome = true
    const t = transportFor(host)
    await assert.rejects(t.call('echo', 1, 2000), (e: HostError) => e.status === 401 && /identity changed/.test(e.message))
    assert.deepEqual(t.state, { kind: 'stopped', why: 'identityChanged' })
    assert.equal(host.conns[0]!.socket.closeCode, 4001)
    await pause(120)
    assert.equal(host.conns.length, 1)
    await assert.rejects(t.call('echo', 1, 2000), (e: HostError) => e.status === 401)
    assert.equal(connectionForState(t.state).kind, 'unauthorized')
  })

  test('close 4003 stops with revoked; 4400 asks for an update', async () => {
    for (const [code, status, why] of [[4003, 401, 'revoked'], [4400, 426, 'upgradeRequired']] as const) {
      const host = new FakeHost()
      const t = transportFor(host)
      await t.call('echo', 1, 2000)
      host.conns[0]!.socket.end(code)
      await until(() => t.state.kind === 'stopped', `stop on ${code}`)
      assert.equal((t.state as Extract<ChannelState, { kind: 'stopped' }>).why, why)
      await assert.rejects(t.call('echo', 1, 2000), (e: HostError) => e.status === status)
      await pause(60)
      assert.equal(host.conns.length, 1, `no retry after ${code}`)
    }
  })

  test('a terminal close beats a reconnect() asked for by a consumer while the link ends', async () => {
    const host = new FakeHost()
    const t = transportFor(host)
    await t.call('echo', 1, 2000)
    t.stream('/term/t1', () => {}, () => t.reconnect())
    await until(() => host.conns[0]!.inner.some((m) => m.sub), 'the subscription')
    host.conns[0]!.socket.end(4003)
    await until(() => t.state.kind === 'stopped', 'stopped')
    assert.deepEqual(t.state, { kind: 'stopped', why: 'revoked' })
    await pause(80)
    assert.equal(host.conns.length, 1, 'no new socket')
    assert.equal(t.state.kind, 'stopped')
  })

  test('an identity mismatch beats a reconnect() that lands while the direct race decides', async () => {
    const host = new FakeHost()
    host.badWelcome = true
    const factory: SocketFactory = (url, headers) => {
      const socket = host.factory(url, headers)
      const close = socket.close.bind(socket)
      socket.close = (code) => (code === 4001 && t.reconnect(), close(code))
      return socket
    }
    const t = transportFor(host, { socketFactory: factory })
    t.start()
    await until(() => t.state.kind === 'stopped', 'stopped')
    assert.deepEqual(t.state, { kind: 'stopped', why: 'identityChanged' })
    await pause(80)
    assert.equal(host.conns.length, 1, 'no new socket')
  })

  test('calls and streams in flight when the transport stops get the stop error, not "unreachable"', async () => {
    for (const [code, status] of [[4003, 401], [4400, 426]] as const) {
      const host = new FakeHost()
      host.onInner = (_c, msg) => msg.m === 'slow' || msg.sub === 'term' || undefined
      const t = transportFor(host)
      await t.call('echo', 1, 2000)
      const pending = t.call('slow', null, 5000)
      const ended = new Promise<HostError | null>((resolve) => t.stream('/term/t1', () => {}, resolve))
      await until(() => host.conns[0]!.inner.some((m) => m.m === 'slow') && host.conns[0]!.inner.some((m) => m.sub), 'both requests')
      host.conns[0]!.socket.end(code)
      await assert.rejects(pending, (e: HostError) => e.status === status)
      assert.equal((await ended)?.status, status, `stream ended by ${code}`)
    }
  })

  test('other closes retry with a fresh handshake; the state shows failed in between', async () => {
    const host = new FakeHost()
    const t = transportFor(host)
    const kinds: string[] = []
    t.onStateChange = (s) => kinds.push(s.kind)
    await t.call('echo', 1, 2000)
    host.conns[0]!.socket.end(1006)
    await until(() => host.conns.length === 2 && t.state.kind === 'ready', 'reconnect')
    assert.deepEqual(kinds, ['ready', 'failed', 'connecting', 'ready'])
    assert.equal(host.conns[1]!.helloes.length, 1)
  })

  test('a plaintext reject on a saved computer does not stop it', async () => {
    const host = new FakeHost()
    host.rejectWith = () => ({ t: 'reject', code: 'revoked', message: 'forged?' })
    const t = transportFor(host)
    t.start()
    await until(() => host.conns.length >= 3, 'retries')
    await until(() => t.state.kind === 'failed', 'the failed state')
    assert.equal((t.state as { reason?: string }).reason, 'forged?')
    assert.ok(host.conns.length >= 3)
  })

  test('reconnect() replaces the channel', async () => {
    const host = new FakeHost()
    const t = transportFor(host)
    await t.call('echo', 1, 2000)
    t.reconnect()
    await until(() => host.conns.length === 2 && t.state.kind === 'ready', 'the second channel')
    assert.equal(host.conns[0]!.socket.closeCode, 1000)
  })

  test('shutdown ends everything and refuses new work', async () => {
    const host = new FakeHost()
    host.onInner = (_c, msg) => msg.m === 'slow' || undefined
    const t = transportFor(host)
    await t.call('echo', 1, 2000)
    const pending = t.call('slow', null, 5000)
    const ended = new Promise<HostError | null>((resolve) => t.stream('/term/t1', () => {}, resolve))
    await until(() => host.conns[0]!.inner.some((m) => m.m === 'slow'), 'the slow call')
    t.shutdown()
    await assert.rejects(pending, (e: HostError) => e.status === 401)
    assert.equal((await ended)?.status, 401)
    assert.equal(host.conns[0]!.socket.closeCode, 1000)
    await assert.rejects(t.call('echo', 1, 100), (e: HostError) => e.status === 401)
  })
})

describe('plaintext before authentication', () => {
  const pongOfLength = (length: number) => {
    const pad = length - JSON.stringify({ t: 'pong', p: '' }).length
    return { t: 'pong', p: 'x'.repeat(pad) }
  }

  test('text over 1 MiB closes the link as a protocol error; exactly 1 MiB is read', async () => {
    const host = new FakeHost()
    const t = transportFor(host)
    await t.call('echo', 1, 2000)
    const first = host.conns[0]!
    first.plain(pongOfLength(MAX_TEXT))
    await pause(60)
    assert.equal(first.socket.closeCode, null)
    first.plain(pongOfLength(MAX_TEXT + 1))
    await until(() => first.socket.closeCode === 4002, 'close 4002')
    await until(() => host.conns.length === 2 && t.state.kind === 'ready', 'a new channel')
  })

  test('a welcome whose ek or sig has the wrong size is a protocol error, before any decoding', async () => {
    for (const [ek, sig] of [['A'.repeat(44), 'A'.repeat(86)], ['A'.repeat(43), 'A'.repeat(88)], ['A'.repeat(43000), 'A'.repeat(86)]]) {
      const host = new FakeHost()
      host.rejectWith = () => ({ t: 'welcome', v: 1, ek, sig })
      const t = transportFor(host)
      t.start()
      await until(() => host.conns[0]?.socket.closeCode === 4002, `close 4002 for ${ek.length}/${sig.length}`)
      assert.notEqual(t.state.kind, 'stopped', 'not taken for an identity change')
      t.shutdown()
    }
  })
})

describe('a relay that refuses the upgrade', () => {
  const cloud = computer({ urls: [], cloud: 'https://api.example.com' })
  const refuse = (...statuses: (number | null)[]) => (n: number) => statuses[n] ?? null

  test('403 is retried three times in a row, then the transport stops as unauthorized', async () => {
    const host = new FakeHost()
    host.refuseWith = () => 403
    const t = transportFor(host, { computer: cloud })
    t.start()
    await until(() => t.state.kind === 'stopped', 'stopped')
    assert.deepEqual(t.state, { kind: 'stopped', why: 'unauthorized' })
    await pause(80)
    assert.equal(host.conns.length, 4, 'one try and three retries')
    await assert.rejects(t.call('echo', 1, 500), (e: HostError) => e.status === 401)
  })

  test('a finished handshake resets the count of refusals', async () => {
    const host = new FakeHost()
    host.refuseWith = refuse(403, 403, 403, null, 403, 403, 403)
    const t = transportFor(host, { computer: cloud })
    t.start()
    await until(() => t.state.kind === 'ready', 'ready after three refusals')
    assert.equal(host.conns.length, 4)
    host.conns[3]!.socket.end(1006)
    await until(() => host.conns.length === 8 && t.state.kind === 'ready', 'the fifth refusal to be retried')
    assert.equal(await t.call('echo', 2, 2000), 2)
  })

  test('426 stops as upgradeRequired at once; other statuses retry', async () => {
    const upgrade = new FakeHost()
    upgrade.refuseWith = refuse(426)
    const t = transportFor(upgrade, { computer: cloud })
    t.start()
    await until(() => t.state.kind === 'stopped', 'stopped')
    assert.deepEqual(t.state, { kind: 'stopped', why: 'upgradeRequired' })
    await assert.rejects(t.call('echo', 1, 500), (e: HostError) => e.status === 426)
    await pause(60)
    assert.equal(upgrade.conns.length, 1)

    const flaky = new FakeHost()
    flaky.refuseWith = refuse(500, 502, 403)
    const u = transportFor(flaky, { computer: cloud })
    u.start()
    await until(() => u.state.kind === 'ready', 'ready after 500, 502 and one 403')
    assert.equal(flaky.conns.length, 4)
    assert.equal(await u.call('echo', 1, 2000), 1)
  })
})

describe('the direct race', () => {
  test('the first completed handshake wins and the others close', async () => {
    const host = new FakeHost()
    host.welcomeDelay = (url) => (url.includes(':1/') ? Infinity : url.includes(':2/') ? 10 : 90)
    const t = transportFor(host, { computer: computer({ urls: ['http://h:1', 'http://h:2', 'http://h:3'] }), timing: { ...FAST, directBudgetMs: 400 } })
    await t.call('echo', 1, 2000)
    const [a, b, c] = host.conns
    assert.deepEqual(host.conns.map((x) => x.url), ['ws://h:1/channel?v=1', 'ws://h:2/channel?v=1', 'ws://h:3/channel?v=1'])
    await until(() => a!.socket.closeCode === 1000 && c!.socket.closeCode === 1000, 'the losers to close')
    assert.equal(b!.socket.closeCode, null)
    assert.equal(b!.inner[0]!.m, 'echo')
  })

  test('when no direct address answers in time the relay takes over', async () => {
    const host = new FakeHost()
    host.welcomeDelay = () => Infinity
    const t = transportFor(host, { computer: computer({ urls: ['http://h:1'], cloud: 'https://api.example.com' }) })
    assert.equal(await t.call('echo', 1, 3000), 1)
    assert.deepEqual(host.conns.map((c) => c.url.split('/')[0] + '//' + c.url.split('/')[2]), ['ws://h:1', 'wss://api.example.com'])
    assert.equal(host.conns[0]!.socket.closeCode, 1000)
    assert.deepEqual(t.state, { kind: 'ready', route: 'relay' })
  })
})

describe('the relay', () => {
  const cloud = computer({ urls: [], cloud: 'https://api.example.com' })

  test('signs the upgrade, handshakes on presence and ends streams when the computer goes away', async () => {
    const host = new FakeHost()
    const t = transportFor(host, { computer: cloud })
    assert.equal(await t.call('echo', 1, 2000), 1)
    const conn = host.conns[0]!
    assert.equal(conn.url, `wss://api.example.com/v1/relay/device/${ID}?v=1`)
    const header = conn.headers!['Codync-Sig']!
    const f = Object.fromEntries(header.split(',').map((p) => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)]))
    assert.equal(f.v, '1')
    assert.equal(f.kid, identity.publicKey)
    const canonical = rc.sigCanonical('GET', 'api.example.com', `/v1/relay/device/${ID}?v=1`, Number(f.ts), f.nonce!, new Uint8Array())
    assert.ok(rc.verify(unb64url(f.kid!), unb64url(f.sig!), new TextEncoder().encode(canonical)))

    const ends: (HostError | null)[] = []
    t.stream('/term/t1', () => {}, (e) => ends.push(e))
    await until(() => conn.inner.some((m) => m.sub), 'the subscription')
    conn.presence(false, 1234)
    await until(() => t.state.kind === 'hostOffline', 'hostOffline')
    assert.deepEqual(t.state, { kind: 'hostOffline', lastSeen: 1234 })
    assert.equal(ends.length, 1)
    assert.equal(ends[0]!.status, 0)
    await assert.rejects(t.call('echo', 1, 100), (e: HostError) => e.status === 0 && /offline/.test(e.message))
    assert.equal(connectionForState(t.state).kind, 'computerOffline')
    assert.equal(conn.socket.closeCode, null, 'the socket stays for the next presence')

    conn.presence(true)
    await until(() => t.state.kind === 'ready', 'ready again')
    assert.equal(conn.helloes.length, 2, 'a fresh hello after presence online')
    assert.equal(await t.call('echo', 2, 2000), 2)
    assert.equal(host.conns.length, 1)
  })

  test('a relay re-handshake drops the old keys and restarts the frame counters', async () => {
    const host = new FakeHost()
    const t = transportFor(host, { computer: cloud })
    await t.call('echo', 1, 2000)
    const conn = host.conns[0]!
    conn.presence(true)
    await until(() => conn.helloes.length === 2, 'the second hello')
    assert.equal(await t.call('echo', 2, 2000), 2)
    const frames = conn.raw.filter((r) => r.startsWith('{"t":"f"')).map((r) => JSON.parse(r).c as number)
    assert.ok(frames.includes(0) && frames.filter((c) => c === 0).length === 2, `counters restart at 0: ${frames}`)
  })

  test('pings every interval and gives up on a silent socket', async () => {
    const host = new FakeHost()
    const t = transportFor(host, { computer: cloud, timing: { ...FAST, relayPingMs: 25, relayDeadMs: 100 } })
    await t.call('echo', 1, 2000)
    await until(() => host.conns[0]!.raw.filter((r) => r === '{"t":"ping"}').length >= 2, 'pings')
    host.conns[0]!.plain({ t: 'pong' })
    await until(() => host.conns[0]!.socket.closeCode === 1011, 'close 1011')
    await until(() => host.conns.length === 2, 'a retry')
  })

  test('a pairing socket adds the offer id and the hello says pair', async () => {
    const host = new FakeHost()
    const code = b64url(new Uint8Array(16).fill(3))
    host.onInner = (conn, msg) => {
      if (msg.m !== 'pair') return
      conn.send({ id: msg.id, ok: { computerId: ID, name: 'Studio Mac' } })
      setTimeout(() => conn.socket.end(4100), 5)
      return true
    }
    const result = await pair({ computer: cloud, code }, identity, 'Pixel', host.factory, { random: () => 0, timing: FAST })
    const conn = host.conns[0]!
    assert.equal(conn.url, `wss://api.example.com/v1/relay/device/${ID}?v=1&pair=${rc.offerId(unb64url(code))}`)
    assert.equal(conn.helloes[0]!.pair, true)
    assert.deepEqual(conn.requests[0], { id: 1, m: 'pair', b: { code, name: 'Pixel', platform: 'android' } })
    assert.equal(result.name, 'Studio Mac')
  })
})

describe('keepalive on a direct channel', () => {
  test('an idle channel is probed, so it stays up; a silent one is closed', async () => {
    const host = new FakeHost()
    const t = transportFor(host, { timing: { ...FAST, directPingMs: 20, directDeadMs: 70 } })
    await t.call('echo', 1, 2000)
    await pause(250)
    assert.equal(host.conns.length, 1, 'probes keep it alive')
    assert.ok(host.conns[0]!.requests.filter((m) => m.m === 'usage').length >= 3)
    host.mute = true
    await until(() => host.conns[0]!.socket.closeCode === 1011, 'close 1011')
  })
})

describe('pairing and connecting', () => {
  test('pair() sends the code with platform android, checks the id and returns the host name', async () => {
    const host = new FakeHost()
    const code = b64url(new Uint8Array(16).fill(3))
    host.onInner = (conn, msg) => {
      if (msg.m !== 'pair') return
      conn.send({ id: msg.id, ok: { computerId: ID, name: 'Studio Mac' } })
      setTimeout(() => conn.socket.end(4100), 5)
      return true
    }
    const result = await pair({ computer: computer(), code }, identity, 'Pixel', host.factory, { random: () => 0, timing: FAST })
    assert.equal(result.name, 'Studio Mac')
    assert.equal(result.id, ID)
    assert.equal(host.conns[0]!.helloes[0]!.pair, true)
    assert.deepEqual(host.conns[0]!.requests, [{ id: 1, m: 'pair', b: { code, name: 'Pixel', platform: 'android' } }])
    await pause(40)
    assert.equal(host.conns.length, 1, 'no reconnect after 4100')
  })

  test('pair() refuses an answer for another computer', async () => {
    const host = new FakeHost()
    host.onInner = (conn, msg) => {
      conn.send({ id: msg.id, ok: { computerId: 'B'.repeat(22), name: 'x' } })
      return true
    }
    await assert.rejects(pair({ computer: computer(), code: b64url(new Uint8Array(16)) }, identity, 'Pixel', host.factory, { timing: FAST }), (e: HostError) => e.status === 401)
  })

  test('pair() passes on the host error when the code is wrong', async () => {
    const host = new FakeHost()
    host.onInner = (conn, msg) => {
      conn.send({ id: msg.id, err: { status: 403, message: 'This pairing code expired. Show a new one on the computer.' } })
      return true
    }
    await assert.rejects(pair({ computer: computer(), code: b64url(new Uint8Array(16)) }, identity, 'Pixel', host.factory, { timing: FAST }), (e: HostError) => e.status === 403)
  })

  test('connect() returns a live transport, or throws when it is stopped for good', async () => {
    const host = new FakeHost()
    const t = await connect(computer(), identity, host.factory, { random: () => 0, timing: FAST })
    transports.push(t)
    assert.equal(t.state.kind, 'ready')
    const revoked = new FakeHost()
    revoked.rejectWith = () => null
    revoked.badWelcome = true
    await assert.rejects(connect(computer(), identity, revoked.factory, { timing: FAST }), (e: HostError) => e.status === 401)
  })
})

describe('device identity', () => {
  test('keeps its seeds in the secret store and loads the same keys back', async () => {
    const map = new Map<string, string>()
    const store = { get: async (k: string) => map.get(k) ?? null, set: async (k: string, v: string) => void map.set(k, v) }
    const first = await loadDeviceIdentity(store)
    assert.deepEqual([...map.keys()].sort(), ['codync.device-key', 'codync.push-key'])
    const again = await loadDeviceIdentity(store)
    assert.equal(again.publicKey, first.publicKey)
    assert.equal(again.pushKey, first.pushKey)
    assert.equal(unb64url(first.publicKey).length, 32)
    map.set('codync.device-key', 'AAAA')
    await assert.rejects(loadDeviceIdentity(store), /damaged/)
  })

  test('the signature header verifies against its own canonical string', () => {
    const header = identity.signatureHeader('get', 'Host.example:8443', '/p?x=1', new Uint8Array([1, 2, 3]))
    const f = Object.fromEntries(header.split(',').map((p) => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)]))
    const canonical = rc.sigCanonical('GET', 'host.example:8443', '/p?x=1', Number(f.ts), f.nonce!, new Uint8Array([1, 2, 3]))
    assert.ok(rc.verify(unb64url(f.kid!), unb64url(f.sig!), new TextEncoder().encode(canonical)))
  })
})
