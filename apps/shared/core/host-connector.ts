// Opens channels to computers (§7.5) and pairs new ones from a QR (§4.1). Port of HostConnector.swift.

import { ChannelTransport, type ChannelTransportOptions } from './channel-transport.ts'
import type { SocketFactory } from './channel-socket.ts'
import { STOP_MESSAGES, stopError } from './channel-state.ts'
import type { DeviceIdentity } from './device-identity.ts'
import { HostError } from './host-client.ts'
import type { Computer } from './models.ts'
import type { PairingLink } from './pairing-link.ts'

/** Test seams: clock, jitter and shortened waits. */
type Seams = Pick<ChannelTransportOptions, 'now' | 'random' | 'timing'>

/**
 * Direct first (1.5 s), else the relay. The transport stays alive while the computer is offline and reconnects on its own;
 * `shutdown()` ends it. Throws if the first attempt stops for good (revoked, identity changed, needs an update).
 */
export async function connect(computer: Computer, identity: DeviceIdentity, socketFactory: SocketFactory, seams: Seams = {}): Promise<ChannelTransport> {
  const transport = new ChannelTransport({ computer, identity, socketFactory, ...seams })
  transport.start()
  const state = await transport.whenState((s) => s.kind !== 'connecting', 15_000)
  if (state.kind !== 'stopped') return transport
  transport.shutdown()
  throw stopError(state.why, state.message)
}

/**
 * Proves the QR's one-time code inside a channel to the QR's host key; the host then authorizes this device and closes
 * with `4100 paired`. Returns the computer under the name the host gave.
 */
export async function pair(link: PairingLink, identity: DeviceIdentity, deviceName: string, socketFactory: SocketFactory, seams: Seams = {}): Promise<Computer> {
  const transport = new ChannelTransport({ computer: link.computer, identity, socketFactory, pairingCode: link.code, ...seams })
  try {
    const res = (await transport.call('pair', { code: link.code, name: deviceName, platform: 'android' }, 30_000)) as { computerId?: unknown; name?: unknown }
    if (res?.computerId !== link.computer.id) throw new HostError(401, STOP_MESSAGES.identityChanged)
    // The host closes with 4100 right behind its answer: let it finish before this side hangs up.
    await transport.whenState((s) => s.kind === 'stopped', 3000)
    return { ...link.computer, name: typeof res.name === 'string' && res.name ? res.name : link.computer.name }
  } finally {
    transport.shutdown()
  }
}
