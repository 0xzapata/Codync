// The computers this device is paired with, and one channel + BotStore per computer (the computers half of
// AccountStore.swift and BotStore+Connection.swift's setActive). Screens only render this model.
// Rules it keeps: a transport lives for one active period (`setActive(false)` shuts it down so the host sends pushes);
// a store is paused or retired BEFORE its transport is shut down, or the transport's `stopped` would show as "no access".

import { BotStore } from './bot-store.ts'
import { draftsKey, mirrorCacheKey } from './bot-mirror.ts'
import type { SocketFactory } from './channel-socket.ts'
import { ChannelTransport, type ChannelTransportOptions } from './channel-transport.ts'
import type { ClientEnv } from './client-env.ts'
import { loadDeviceIdentity, type DeviceIdentity, type SecretStore } from './device-identity.ts'
import { HostError } from './host-client.ts'
import { pair } from './host-connector.ts'
import type { Computer } from './models.ts'
import { Observable } from './observable.ts'
import { PairingError, parsePairingLink } from './pairing-link.ts'
import { COMPUTERS_KEY, parseSavedComputers } from './saved-computers.ts'

export { COMPUTERS_KEY, parseSavedComputers }

export interface PairedComputersOptions {
  storage: ClientEnv['storage']
  secrets: SecretStore
  socketFactory: SocketFactory
  env: ClientEnv
  /** The app's own pairing scheme. */
  scheme: 'codync' | 'codync-dev'
  /** What the computer lists this device as. */
  deviceName: string
  /** Test seams: clock, jitter and shortened waits. */
  seams?: Pick<ChannelTransportOptions, 'now' | 'random' | 'timing'>
}

/** A host before 2.16.0 answers `platform: android` with a 400 whose message names `ios or macos` only, then closes with 4002. */
const refusesAndroid = (e: unknown) => e instanceof HostError && e.status === 400 && /platform/.test(e.message) && !/android/.test(e.message)

export class PairedComputers extends Observable {
  /** In saved order. Loaded in the constructor, so a screen never mistakes "not loaded yet" for "no computers". */
  computers: Computer[]
  stores = new Map<string, BotStore>()
  lastError: string | null = null

  private readonly o: PairedComputersOptions
  private readonly transports = new Map<string, ChannelTransport>()
  private identity: DeviceIdentity | null = null
  private loading: Promise<DeviceIdentity> | null = null
  private active = true

  constructor(options: PairedComputersOptions) {
    super()
    this.o = options
    let text = ''
    try {
      text = options.storage.getItem(COMPUTERS_KEY) ?? ''
    } catch {}
    this.computers = parseSavedComputers(text)
  }

  /** Loads this device's keys once, then opens a store per saved computer. Never rejects: a damaged key lands in `lastError`. */
  async start() {
    try {
      await this.loadIdentity()
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error)
      this.changed()
      return
    }
    for (const computer of this.computers) if (!this.stores.has(computer.id)) this.open(computer)
  }

  /** Pairs from a scanned or pasted link, saves the computer and connects it. Throws an Error whose message is for the user. */
  async pair(text: string): Promise<Computer> {
    const link = parsePairingLink(text, this.o.scheme)
    const identity = await this.loadIdentity()
    let paired: Computer
    try {
      paired = await pair(link, identity, this.o.deviceName, this.o.socketFactory, this.o.seams)
    } catch (error) {
      if (refusesAndroid(error)) throw new PairingError('outdatedHost')
      throw error instanceof Error ? error : new Error(String(error))
    }
    // Pairing again keeps what this device chose (the color); the keys and addresses are the new ones.
    const known = this.computers.find((c) => c.id === paired.id)
    const computer: Computer = { ...known, ...paired }
    this.computers = known ? this.computers.map((c) => (c.id === computer.id ? computer : c)) : [...this.computers, computer]
    this.persist()
    this.open(computer)
    return computer
  }

  /** Disconnects and removes a computer, with its cached mirror and drafts. */
  forget(id: string) {
    this.close(id)
    this.computers = this.computers.filter((c) => c.id !== id)
    this.persist()
    // ponytail: KeyValueStore has no remove; an emptied key reads as missing. Add removeItem when the Android adapter can delete.
    for (const key of [mirrorCacheKey(id), draftsKey(id)]) {
      try {
        this.o.storage.setItem(key, '')
      } catch {}
    }
  }

  /** Background: close every socket so the host sends pushes. Foreground: fresh transports. Idempotent both ways. */
  setActive(active: boolean) {
    if (active === this.active) return
    this.active = active
    for (const [id, store] of this.stores) {
      if (active) {
        store.restartStream()
      } else {
        store.pause()
        this.transports.get(id)?.shutdown()
        this.transports.delete(id)
      }
    }
  }

  /**
   * A computer this device uses that will not come back as it is: it turned this device away (revoked, identity changed),
   * or it is offline while another computer with its name is online (the same machine under a new identity).
   */
  isStale(id: string): boolean {
    const store = this.stores.get(id)
    if (!store) return false
    switch (store.connection.kind) {
      case 'unauthorized':
        return true
      case 'computerOffline':
      case 'offline':
        return [...this.stores.values()].some((s) => s.computer.id !== id && s.computer.name === store.computer.name && s.connection.kind === 'online')
      default:
        return false
    }
  }

  // MARK: plumbing

  private loadIdentity() {
    this.loading ??= loadDeviceIdentity(this.o.secrets).then(
      (identity) => (this.identity = identity),
      (error: unknown) => {
        this.loading = null // a transient secure-store failure must not stick
        throw error
      },
    )
    return this.loading
  }

  private open(computer: Computer) {
    this.close(computer.id)
    const id = computer.id
    const store = new BotStore(computer, false, () => this.transportFor(id), this.o.env)
    store.onComputerChanged = (next) => this.computerChanged(next)
    this.stores.set(id, store)
    this.changed()
    if (this.active) store.start()
  }

  private close(id: string) {
    this.stores.get(id)?.retire()
    this.stores.delete(id)
    this.transports.get(id)?.shutdown()
    this.transports.delete(id)
    this.changed()
  }

  /** The store's transport: the live one, or a fresh one (first use, a new active period, or after the old one stopped for good). */
  private transportFor(id: string): ChannelTransport {
    const current = this.transports.get(id)
    if (current && current.state.kind !== 'stopped') return current
    current?.shutdown()
    const computer = this.computers.find((c) => c.id === id)
    if (!computer || !this.identity) throw new Error('computer not loaded')
    const transport = new ChannelTransport({ computer, identity: this.identity, socketFactory: this.o.socketFactory, ...this.o.seams })
    // The host's own hello (name, addresses, mailbox key) goes through the store, which tells us; the color is only ever local.
    transport.onComputerChanged = (next) => this.stores.get(id)?.updateComputer(({ color }) => (color == null ? next : { ...next, color }))
    this.transports.set(id, transport)
    transport.start()
    return transport
  }

  private computerChanged(next: Computer) {
    if (!this.computers.some((c) => c.id === next.id)) return
    this.computers = this.computers.map((c) => (c.id === next.id ? next : c))
    this.persist()
  }

  private persist() {
    try {
      this.o.storage.setItem(COMPUTERS_KEY, JSON.stringify(this.computers))
    } catch {
      this.lastError = "Couldn't save your computers on this device."
    }
    this.changed()
  }
}
