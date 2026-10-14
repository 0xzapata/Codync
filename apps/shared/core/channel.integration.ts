// Not part of `npm test`: pairs a real `codync-host` with the shared core's channel transport, end to end over the direct path.
//   cd host && cargo build && CODYNC_HOST_BIN=$PWD/target/debug/codync-host node --experimental-strip-types ../apps/shared/core/channel.integration.ts
// Builds nothing itself. The relay path is unit-tested only; its live check needs the cloud.

import { type ChildProcess, spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BotStore } from './bot-store.ts'
import { webSocketFactory, type SocketFactory, type WebSocketCtor, type WebSocketLike } from './channel-socket.ts'
import type { ChannelState } from './channel-state.ts'
import { ChannelTransport } from './channel-transport.ts'
import { loadDeviceIdentity } from './device-identity.ts'
import { HostClient, type HostEvent } from './host-client.ts'
import { connect, pair } from './host-connector.ts'
import type { Bot } from './models.ts'
import { PairedComputers } from './paired-computers.ts'
import { parsePairingLink } from './pairing-link.ts'

const bin = process.env.CODYNC_HOST_BIN
if (!bin) throw new Error('set CODYNC_HOST_BIN to a built codync-host')

const log = (message: string) => console.log(`[channel] ${message}`)
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until<T>(what: string, find: () => T | undefined | false, ms = 20_000): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const found = find()
    if (found) return found
    assert.ok(Date.now() < end, `timed out waiting for ${what}`)
    await pause(25)
  }
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })

const home = mkdtempSync(join(tmpdir(), 'codync-channel-it-'))
let host: ChildProcess | null = null
let hostLog = ''
const transports: ChannelTransport[] = []
const apps: PairedComputers[] = []

async function stopHost() {
  const child = host
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
  child.kill('SIGTERM')
  const timer = setTimeout(() => child.kill('SIGKILL'), 5000)
  await exited
  clearTimeout(timer)
}

let failed = false
try {
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  // The same home and port every time: a restart must come back as the same computer.
  const startHost = async () => {
    const child = spawn(bin, ['serve', '--bind', '127.0.0.1', '--port', String(port)], {
      env: { ...process.env, CODYNC_HOME: home, CODYNC_CLOUD: 'off' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    host = child
    for (const stream of [child.stdout, child.stderr]) stream?.on('data', (chunk: Buffer) => (hostLog = (hostLog + chunk).slice(-4000)))
    child.once('exit', (code, signal) => log(`host exited (${signal ?? code})`))
    // A debug host hashes its own ~300 MB binary before it listens (service::capture_binary_identity): slow on a busy machine.
    const deadline = Date.now() + 60_000
    for (;;) {
      try {
        const res = await fetch(`${base}/health`)
        if (res.ok) return (await res.json()) as { version: string; computerId: string }
      } catch {}
      assert.ok(Date.now() < deadline, 'the host did not start')
      await pause(100)
    }
  }
  const healthJson = await startHost()
  log(`host ${healthJson.version} is up on ${base}`)

  const token = readFileSync(join(home, 'token'), 'utf8').trim()
  const local = async (method: string, body: unknown = {}) => {
    const res = await fetch(`${base}/api/${method}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const json = (await res.json()) as any
    assert.ok(res.ok, `${method} failed: ${JSON.stringify(json)}`)
    return json
  }

  // The QR's `urls` hold this machine's LAN/Tailscale addresses; the test host listens on loopback only, so connect there instead.
  // The scheme is the host build's own (`codync-dev` for a default `cargo build`, `codync` for CODYNC_ENV=main).
  const { pairingUrl } = (await local('pairing')) as { pairingUrl: string }
  const scheme = pairingUrl.slice(0, pairingUrl.indexOf('://'))
  assert.ok(scheme === 'codync' || scheme === 'codync-dev', `unexpected scheme ${scheme}`)
  const link = parsePairingLink(pairingUrl, scheme)
  assert.equal(link.computer.id, healthJson.computerId)
  link.computer.urls = [base]
  log(`parsed the ${scheme}:// pairing link for ${link.computer.name}`)

  // Records every close code at the WebSocket level, whatever the transport does with them.
  const closes: number[] = []
  const NodeWebSocket = globalThis.WebSocket as unknown as WebSocketCtor
  class RecordingWebSocket extends (NodeWebSocket as new (url: string) => WebSocketLike & { addEventListener(type: 'close', fn: (e: { code: number }) => void): void }) {
    constructor(url: string) {
      super(url)
      this.addEventListener('close', (e) => closes.push(e.code))
    }
  }
  let dials = 0
  const base_factory = webSocketFactory(RecordingWebSocket as unknown as WebSocketCtor)
  const factory: SocketFactory = (url, headers) => {
    dials++
    return base_factory(url, headers)
  }
  const store = new Map<string, string>()
  const identity = await loadDeviceIdentity({ get: async (k) => store.get(k) ?? null, set: async (k, v) => void store.set(k, v) })

  const paired = await pair(link, identity, 'Integration Pixel', factory)
  assert.equal(paired.id, link.computer.id)
  assert.ok(closes.includes(4100), `the pairing channel closed with 4100 (saw ${closes})`)
  log(`paired as android; the host calls itself "${paired.name}"; the pairing channel closed with 4100`)

  const transport = await connect(paired, identity, factory)
  transports.push(transport)
  assert.deepEqual(transport.state, { kind: 'ready', route: 'direct' })
  log('reconnected normally (no pair flag)')

  const client = new HostClient(transport)
  const hello = await client.hello()
  assert.equal(hello.version, healthJson.version)
  assert.equal(hello.computerId, link.computer.id)
  assert.equal(hello.signKey, link.computer.signKey)
  log(`hello: version ${hello.version}, computerId ${hello.computerId}`)
  await until('the inner hello merge', () => transport.computer.urls.length > 0 && transport.computer.boxKey === link.computer.boxKey)

  const events: HostEvent[] = []
  let streamEnd: unknown = 'open'
  client.events(0, 'android', (e) => events.push(e), (e) => (streamEnd = e))
  const first = await until('the hello event', () => events.find((e) => e.type === 'hello'))
  assert.equal(first.type === 'hello' && first.hostId.length > 0, true)
  log('events subscription (client android) delivered the hello event')

  const agent = fileURLToPath(new URL('../../../host/tests/fake_agent.py', import.meta.url))
  const created = await client.call<{ bot: Bot }>('createBot', {
    name: 'Tester', backend: 'custom', command: `python3 -u '${agent}'`, cwd: home, permission: 'auto', connectors: [], skills: [],
  })
  const botId = created.bot.id
  await until('the bot event', () => events.some((e) => e.type === 'bot' && e.bot.id === botId))
  log(`created bot ${botId} over the channel and saw its event`)

  await client.send(botId, 'go', 'it-1', null, null)
  const done = await until('the final agent entry', () => events.find((e) => e.type === 'entry' && e.entry.botId === botId && e.entry.kind === 'agent' && e.entry.data.final === true))
  assert.ok(done.type === 'entry' && String(done.entry.data.text).startsWith('Done'), 'the fake agent answers "Done: ..."')
  log('sent a message and got the agent reply')

  // The unmodified BotStore on the same kind of transport (a second channel, as a second device screen would be).
  const second = await connect(paired, identity, factory)
  transports.push(second)
  const memory = new Map<string, string>()
  const mirror = new BotStore(paired, false, () => second, { appVersion: hello.version, client: 'android', minHost: '2.16.0', storage: { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v) }, files: null as never })
  mirror.start()
  await until('the store to go online with the bot', () => mirror.connection.kind === 'online' && mirror.bots.has(botId))
  mirror.retire()
  log('an unmodified BotStore went online over the transport and mirrored the bot')
  second.shutdown()

  const listed = (await local('devices')) as { devices: { key: string; platform: string; name: string; connected: boolean }[] }
  const android = listed.devices.find((d) => d.platform === 'android')
  assert.ok(android, `no android device in ${JSON.stringify(listed)}`)
  assert.equal(android.key, identity.publicKey)
  assert.equal(android.connected, true)
  log(`devices lists "${android.name}" (android, connected)`)

  const before = dials
  await local('revokeDevice', { key: android.key })
  const stateNow = (): ChannelState => transport.state
  await until('the transport to stop', () => stateNow().kind === 'stopped')
  const stopped = stateNow()
  assert.equal(stopped.kind === 'stopped' && stopped.why, 'revoked', JSON.stringify(stopped))
  await until('the 4003 close', () => closes.includes(4003))
  log('revokeDevice: the channel closed with 4003 and the transport stopped as revoked')
  await pause(5000)
  assert.equal(dials, before, 'no reconnect attempts after the revoke')
  assert.equal(streamEnd !== 'open', true, 'the open events stream ended')
  log('5 s later: zero reconnect attempts')

  // PairedComputers on the same host: a second device with its own keys, as the Android app would use the shared core.
  const disk = new Map<string, string>()
  const storage = { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v) }
  const secrets = new Map<string, string>()
  // The host advertises its LAN and Tailscale addresses after the first hello and the app saves them; this host listens on
  // loopback only, so every direct address goes to it (a real host listens on the addresses it advertises).
  const toTestHost: SocketFactory = (url, headers) => factory(url.replace(/^ws:\/\/[^/]+/, `ws://127.0.0.1:${port}`), headers)
  const openApp = () => {
    const app = new PairedComputers({
      storage, secrets: { get: async (k) => secrets.get(k) ?? null, set: async (k, v) => void secrets.set(k, v) }, socketFactory: toTestHost,
      env: { appVersion: healthJson.version, client: 'android', minHost: '2.16.0', storage, files: null as never }, scheme, deviceName: 'Integration Pixel 2',
    })
    apps.push(app)
    return app
  }
  const storeOf = (app: PairedComputers) => app.stores.get(link.computer.id)
  const kinds = (app: PairedComputers) => storeOf(app)?.connection.kind

  const fresh = ((await local('pairing')) as { pairingUrl: string }).pairingUrl
  const app = openApp()
  await app.start()
  const computer = await app.pair(fresh.replace(/([?&]urls=)[^&]*/, `$1${encodeURIComponent(base)}`))
  assert.equal(computer.id, link.computer.id)
  await until('PairedComputers store online', () => kinds(app) === 'online')
  log(`PairedComputers paired "${computer.name}" from the real link and its store is online`)

  app.setActive(false)
  const idle = dials
  await pause(1500)
  assert.equal(dials, idle, 'a backgrounded app dials nothing')
  app.setActive(true)
  await until('the store online after foregrounding', () => kinds(app) === 'online')
  log('setActive(false) then (true): the store came back online')
  app.setActive(false)

  const restarted = openApp()
  assert.equal(restarted.computers.length, 1, 'the computer was saved')
  await restarted.start()
  await until('the store online after an app restart', () => kinds(restarted) === 'online')
  log('a new PairedComputers over the same storage went online (app restart)')

  const seen: string[] = []
  const watching = storeOf(restarted)!.subscribe(() => seen.push(kinds(restarted)!))
  await stopHost()
  await until('the store to show the host gone', () => kinds(restarted) === 'offline' || kinds(restarted) === 'computerOffline', 30_000)
  log(`host killed: the store shows ${kinds(restarted)}`)
  await startHost()
  await until('the store to come back by itself', () => kinds(restarted) === 'online', 60_000)
  watching()
  log(`host restarted on the same home and port: the store is online again (saw ${[...new Set(seen)].join(' > ')})`)

  const devices = (await local('devices')) as { devices: { key: string; platform: string; name: string }[] }
  const secondDevice = devices.devices.find((d) => d.name === 'Integration Pixel 2')
  assert.ok(secondDevice, `no second device in ${JSON.stringify(devices)}`)
  const beforeRevoke = dials
  await local('revokeDevice', { key: secondDevice.key })
  await until('the store to show unauthorized', () => kinds(restarted) === 'unauthorized')
  assert.equal(restarted.isStale(link.computer.id), true)
  log('revokeDevice: the store shows unauthorized')
  await pause(3000)
  assert.ok(dials - beforeRevoke <= 1, `no retries after the revoke (${dials - beforeRevoke} dials)`)
  log('3 s later: no reconnect attempts')
  console.log('[channel] OK')
} catch (error) {
  failed = true
  console.error('[channel] FAILED', error)
  if (hostLog) console.error('[channel] host output (tail):\n' + hostLog)
} finally {
  for (const t of transports) t.shutdown()
  for (const a of apps) a.setActive(false)
  await stopHost()
  rmSync(home, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
