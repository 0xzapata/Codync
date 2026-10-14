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
  host = spawn(bin, ['serve', '--bind', '127.0.0.1', '--port', String(port)], {
    env: { ...process.env, CODYNC_HOME: home, CODYNC_CLOUD: 'off' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  for (const stream of [host.stdout, host.stderr]) stream?.on('data', (chunk: Buffer) => (hostLog = (hostLog + chunk).slice(-4000)))
  host.once('exit', (code, signal) => log(`host exited (${signal ?? code})`))

  const deadline = Date.now() + 20_000
  let healthJson: { version: string; computerId: string } | null = null
  while (!healthJson) {
    try {
      const res = await fetch(`${base}/health`)
      if (res.ok) healthJson = (await res.json()) as { version: string; computerId: string }
    } catch {}
    if (!healthJson) {
      assert.ok(Date.now() < deadline, 'the host did not start')
      await pause(100)
    }
  }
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
  const mirror = new BotStore(paired, false, () => second, { appVersion: hello.version, storage: { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v) }, files: null as never })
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
  console.log('[channel] OK')
} catch (error) {
  failed = true
  console.error('[channel] FAILED', error)
  if (hostLog) console.error('[channel] host output (tail):\n' + hostLog)
} finally {
  for (const t of transports) t.shutdown()
  await stopHost()
  rmSync(home, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
