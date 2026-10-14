// What a channel is doing and why it ended (spec §7.5-§7.6; ChannelTransport+Connection.swift is the reference).

import type { Connection } from './bot-mirror.ts'
import { HostError } from './host-client.ts'

/** Why a transport gave up for good: only a new transport (or a new pairing) can recover. */
export type StopReason = 'unauthorized' | 'identityChanged' | 'upgradeRequired' | 'revoked' | 'closed'

export type ChannelState =
  | { kind: 'connecting' }
  | { kind: 'ready'; route: 'direct' | 'relay' }
  /** The relay says the computer isn't connected (asleep, off). */
  | { kind: 'hostOffline'; lastSeen: number | null }
  | { kind: 'failed'; reason: string }
  /** `message`: what the host said (a pairing that closed), shown instead of the stock text. */
  | { kind: 'stopped'; why: StopReason; message?: string }

/** How one connection attempt ended. */
export type Outcome =
  /** Reconnect now (paired, rekey). */
  | { kind: 'again' }
  | { kind: 'retry'; reason?: string }
  | { kind: 'stop'; why: StopReason; message?: string }

export const UNREACHABLE = "Can't reach your computer. Is it on and connected to the internet?"

export const STOP_MESSAGES: Record<StopReason, string> = {
  unauthorized: "This device isn't allowed on that computer anymore.",
  revoked: "This device isn't allowed on that computer anymore.",
  identityChanged: "This computer's identity changed. Pair it again to keep using it.",
  upgradeRequired: 'Update Codync to connect to this computer.',
  closed: 'The connection to this computer was closed.',
}

const stop = (why: StopReason, message?: string): Outcome => (message ? { kind: 'stop', why, message } : { kind: 'stop', why })
const RETRY: Outcome = { kind: 'retry' }
const AGAIN: Outcome = { kind: 'again' }

/**
 * WebSocket close codes (channel.rs `close`, `RejectCode::close_code`):
 * 4001 unauthorized, 4003 revoked, 4400 unsupported version, 4410 pairing expired: stop.
 * 4100 paired and 4011 rekey: reconnect now. Anything else (1000, 1006, 1011, 4002, 4008, 4009, 4013...): back off and retry.
 */
export function outcomeForClose(code: number): Outcome {
  switch (code) {
    case 4001:
      return stop('unauthorized')
    case 4003:
      return stop('revoked')
    case 4400:
      return stop('upgradeRequired')
    case 4410:
      return stop('closed', 'This pairing code expired. Show a new one on the computer.')
    case 4100:
    case 4011:
      return AGAIN
    default:
      return RETRY
  }
}

/** A relay upgrade the server refused with an HTTP status (ChannelTransport+Connection.swift `outcome(httpStatus:)`): 426 asks for an update, the rest retry. The caller counts the 403s. */
export const outcomeForRefusal = (status: number): Outcome => (status === 426 ? stop('upgradeRequired') : RETRY)

/** A plaintext `reject` (§6.1): null when a plain retry may succeed (rate limits). `leaseExpired` may come back, so it retries. */
export function outcomeForReject(code: unknown, message: unknown): Outcome | null {
  const reason = typeof message === 'string' && message ? message : undefined
  switch (code) {
    case 'unauthorized':
      return stop('unauthorized', reason)
    case 'revoked':
      return stop('revoked', reason)
    case 'unsupportedVersion':
      return stop('upgradeRequired')
    case 'pairingClosed':
      return stop('closed', reason)
    case 'leaseExpired':
      return { kind: 'retry', reason }
    default:
      return null
  }
}

/** What a call or stream gets once the transport has stopped: 426 asks for an update, anything else is a 401 (BotSync stops retrying on it). */
export const stopError = (why: StopReason, message?: string) => new HostError(why === 'upgradeRequired' ? 426 : 401, message ?? STOP_MESSAGES[why])

/** The `Connection` a store shows for a channel state (BotSync derives the same from the errors its calls get). */
export function connectionForState(state: ChannelState): Connection {
  switch (state.kind) {
    case 'connecting':
      return { kind: 'connecting' }
    case 'ready':
      return { kind: 'online' }
    case 'hostOffline':
      return { kind: 'computerOffline', lastSeen: state.lastSeen }
    case 'failed':
      return { kind: 'offline', message: state.reason }
    case 'stopped':
      return { kind: 'unauthorized', message: state.message ?? STOP_MESSAGES[state.why] }
  }
}
