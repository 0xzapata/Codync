// PairedComputers against the in-process fake host (fake-host.ts): pairing, restarts, forgetting, foreground/background, and
// how the link shows in each store.

import assert from 'node:assert/strict'
import { after, describe, test } from 'node:test'
import { mirrorCacheKey } from './bot-mirror.ts'
import type { ClientEnv, KeyValueStore } from './client-env.ts'
import { acceptPairing, BOX_KEY, computer, FAST, FakeHost, ID, pause, seededSecrets, SIGN_KEY, until } from './fake-host.ts'
import { COMPUTERS_KEY, PairedComputers } from './paired-computers.ts'
import { PairingError } from './pairing-link.ts'
import { b64url } from './relay-encoding.ts'

const CODE = b64url(new Uint8Array(16).fill(3))
const LINK = `codync://pair?v=3&name=Studio&id=${ID}&sk=${SIGN_KEY}&bk=${BOX_KEY}&code=${CODE}&urls=${encodeURIComponent('http://127.0.0.1:1')}`

function memory(initial: unknown = null): KeyValueStore {
  const data = new Map<string, string>(initial === null ? [] : [[COMPUTERS_KEY, JSON.stringify(initial)]])
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
}
const env = (storage: KeyValueStore): ClientEnv => ({ appVersion: '2.16.0', client: 'android', minHost: '2.16.0', storage, files: null as never })

const made: PairedComputers[] = []
function make(host: FakeHost, storage = memory()) {
  const pc = new PairedComputers({
    storage, secrets: seededSecrets(), socketFactory: host.factory, env: env(storage), scheme: 'codync', deviceName: 'Pixel',
    seams: { random: () => 0, timing: FAST },
  })
  made.push(pc)
  return pc
}
after(() => made.forEach((pc) => pc.setActive(false)))

/** A host that redeems pairing codes and keeps events quiet (a `resync` would make a store resubscribe forever). */
function pairingHost() {
  const host = new FakeHost()
  host.resync = false
  host.onInner = acceptPairing()
  return host
}
const saved = (storage: KeyValueStore) => JSON.parse(storage.getItem(COMPUTERS_KEY) ?? '[]') as { id: string; name: string; color?: string }[]
const online = (pc: PairedComputers) => pc.stores.get(ID)?.connection.kind === 'online'
const eventsRequests = (host: FakeHost) => host.conns.flatMap((c) => c.inner.filter((m) => m.sub === 'events'))

describe('pairing', () => {
  test('pair() saves the computer and its store goes online, subscribing as client android', async () => {
    const host = pairingHost()
    const storage = memory()
    const pc = make(host, storage)
    await pc.start()
    assert.deepEqual(pc.computers, [])
    const computer = await pc.pair(LINK)
    assert.equal(computer.id, ID)
    assert.equal(computer.name, 'Studio Mac')
    assert.deepEqual(saved(storage).map((c) => c.id), [ID])
    await until(() => online(pc), 'the store to go online')
    assert.equal(eventsRequests(host)[0]!.b.client, 'android')
    assert.deepEqual(host.conns[0]!.requests[0], { id: 1, m: 'pair', b: { code: CODE, name: 'Pixel', platform: 'android' } })
  })

  test('pairing a known computer again keeps its color and replaces its keys', async () => {
    const host = pairingHost()
    const storage = memory([computer({ color: 'green', boxKey: b64url(new Uint8Array(32).fill(1)), urls: ['http://old:1'] })])
    const pc = make(host, storage)
    await pc.start()
    await pc.pair(LINK)
    assert.equal(pc.computers.length, 1)
    assert.equal(pc.computers[0]!.color, 'green')
    assert.equal(pc.computers[0]!.boxKey, BOX_KEY)
    assert.deepEqual(pc.computers[0]!.urls, ['http://127.0.0.1:1'])
    assert.equal(pc.stores.size, 1)
  })

  test('a host older than 2.16.0, which refuses platform android, gives the update message and saves nothing', async () => {
    const host = new FakeHost()
    host.onInner = (conn, msg) => {
      if (msg.m !== 'pair') return
      conn.send({ id: msg.id, err: { status: 400, message: '`name` and `platform` (ios or macos) are required' } })
      setTimeout(() => conn.socket.end(4002), 5)
      return true
    }
    const storage = memory()
    const pc = make(host, storage)
    await assert.rejects(pc.pair(LINK), (e: Error) => e instanceof PairingError && e.message === 'Update Codync on your computer, then show a new pairing code.')
    assert.equal(storage.getItem(COMPUTERS_KEY), null)
    assert.equal(pc.stores.size, 0)
  })

  test('a link that is not a pairing code, and a code the host refuses, reach the caller as errors with a user message', async () => {
    const pc = make(new FakeHost())
    await assert.rejects(pc.pair('https://example.com'), (e: Error) => e.message === "That isn't a Codync pairing code.")
    const host = new FakeHost()
    host.onInner = (conn, msg) => (conn.send({ id: msg.id, err: { status: 403, message: 'This pairing code expired. Show a new one on the computer.' } }), true)
    await assert.rejects(make(host).pair(LINK), (e: Error) => e.message === 'This pairing code expired. Show a new one on the computer.')
  })
})

describe('restarts and forgetting', () => {
  test('a new PairedComputers over the same storage reconnects (an app restart)', async () => {
    const host = pairingHost()
    const storage = memory()
    const first = make(host, storage)
    await first.start()
    await first.pair(LINK)
    await until(() => online(first), 'the first store')
    first.setActive(false)

    const second = make(host, storage)
    assert.deepEqual(second.computers.map((c) => c.id), [ID], 'loaded before start(), so a screen never sees "no computers" by mistake')
    await second.start()
    await until(() => online(second), 'the store after the restart')
    assert.equal(second.stores.size, 1)
  })

  test('forget() closes the socket, removes the computer and drops its mirror cache', async () => {
    const host = pairingHost()
    const storage = memory()
    const pc = make(host, storage)
    await pc.start()
    await pc.pair(LINK)
    await until(() => online(pc), 'online')
    pc.stores.get(ID)!.saveCache()
    assert.ok(storage.getItem(mirrorCacheKey(ID)), 'the mirror is cached')
    const conn = host.conns.at(-1)!

    pc.forget(ID)
    assert.deepEqual(pc.computers, [])
    assert.equal(pc.stores.size, 0)
    assert.deepEqual(saved(storage), [])
    assert.ok(!storage.getItem(mirrorCacheKey(ID)), 'the cache is gone')
    await until(() => conn.socket.closeCode === 1000, 'the socket to close')
    const dials = host.conns.length
    await pause(150)
    assert.equal(host.conns.length, dials, 'no reconnect after forgetting')
  })
})

describe('foreground and background', () => {
  test('setActive(false) closes the sockets and setActive(true) comes back online; both are idempotent', async () => {
    const host = pairingHost()
    const pc = make(host)
    await pc.start()
    await pc.pair(LINK)
    await until(() => online(pc), 'online')
    const first = host.conns.at(-1)!

    pc.setActive(false)
    pc.setActive(false)
    await until(() => first.socket.closeCode === 1000, 'the background close')
    await pause(150)
    const dials = host.conns.length
    assert.equal(dials, 2, 'the pairing socket and one channel, nothing after the close')

    pc.setActive(true)
    pc.setActive(true)
    await until(() => host.conns.length === dials + 1 && host.conns.at(-1)!.inner.some((m) => m.sub === 'events'), 'a fresh channel with an events stream')
    assert.equal(host.conns.length, dials + 1, 'the second setActive(true) opens nothing')
    await until(() => online(pc), 'online again')
  })
})

describe('how the link shows in the store', () => {
  test('a revoked device shows unauthorized at once and the channel is not retried', async () => {
    const host = pairingHost()
    const pc = make(host)
    await pc.start()
    await pc.pair(LINK)
    await until(() => online(pc), 'online')
    const dials = host.conns.length
    const at = Date.now()
    host.conns.at(-1)!.socket.end(4003)
    await until(() => pc.stores.get(ID)!.connection.kind === 'unauthorized', 'unauthorized')
    assert.ok(Date.now() - at < 500, 'no grace period for a revoke')
    assert.deepEqual(pc.stores.get(ID)!.connection, { kind: 'unauthorized', message: "This device isn't allowed on that computer anymore." })
    assert.equal(pc.isStale(ID), true)
    await pause(300)
    assert.equal(host.conns.length, dials, 'no retry')
  })

  test('relay presence offline shows computerOffline, and the store is back online as soon as the computer is', async () => {
    const host = new FakeHost()
    host.resync = false
    host.relayOffline = true
    const pc = make(host, memory([computer({ urls: [], cloud: 'https://api.example.com' })]))
    await pc.start()
    await until(() => pc.stores.get(ID)!.connection.kind === 'computerOffline', 'computerOffline', 4000)
    assert.deepEqual(pc.stores.get(ID)!.connection, { kind: 'computerOffline', lastSeen: 1234 })
    assert.equal(pc.isStale(ID), false)

    const at = Date.now()
    host.conns[0]!.presence(true)
    await until(() => online(pc), 'online again', 1500)
    assert.ok(Date.now() - at < 1000, 'not after the events loop backoff')
  })

  test("the host's own hello updates the saved computer and keeps the color picked here", async () => {
    const host = pairingHost()
    const storage = memory([computer({ color: 'green' })])
    const pc = make(host, storage)
    await pc.start()
    await until(() => pc.computers[0]!.name === 'Renamed', 'the merged name')
    assert.equal(pc.computers[0]!.color, 'green')
    assert.equal(pc.stores.get(ID)!.computer.color, 'green')
    assert.deepEqual(saved(storage)[0], { ...pc.computers[0] })
    assert.equal(saved(storage)[0]!.color, 'green')
  })
})
