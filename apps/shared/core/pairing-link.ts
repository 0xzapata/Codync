// A scanned QR or pasted pairing link (spec §4.1): codync://pair?v=3&name=..&id=<computerId>&sk=..&bk=..&code=..&urls=a,b&cloud=..
// Port of Pairing.swift. Short-lived: only the resulting Computer is kept.

import { isCloudUrl, isDirectUrl, parseQuery } from './channel-url.ts'
import type { Computer } from './models.ts'
import { computerId } from './relay-crypto.ts'
import { unb64url } from './relay-encoding.ts'

export interface PairingLink {
  computer: Computer
  code: string
}

/** `notPairingLink`: not ours. `outdatedHost`: the computer speaks another protocol version. `invalid`: damaged. */
export type PairingProblem = 'notPairingLink' | 'outdatedHost' | 'invalid'

const MESSAGES: Record<PairingProblem, string> = {
  notPairingLink: "That isn't a Codync pairing code.",
  outdatedHost: 'Update Codync on your computer, then show a new pairing code.',
  invalid: 'This pairing code is damaged. Show a new one on your computer.',
}

export class PairingError extends Error {
  readonly problem: PairingProblem

  constructor(problem: PairingProblem) {
    super(MESSAGES[problem])
    this.name = 'PairingError'
    this.problem = problem
  }
}

/** `scheme` is the app's own: `codync` or `codync-dev`. Throws PairingError. */
export function parsePairingLink(text: string, scheme: string): PairingLink {
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)\/?\?([^#]*)(?:#.*)?$/i.exec(text.trim())
  if (!m || m[1]!.toLowerCase() !== scheme.toLowerCase() || m[2]!.toLowerCase() !== 'pair') throw new PairingError('notPairingLink')
  let q: Map<string, string>
  try {
    q = parseQuery(m[3]!)
  } catch {
    throw new PairingError('invalid')
  }
  if (q.get('v') !== '3') throw new PairingError('outdatedHost')
  const id = q.get('id')
  const sk = q.get('sk')
  const code = q.get('code')
  const bk = q.get('bk')
  const signPub = sk ? bytes(sk, 32) : null
  if (!id || !sk || !code || !bk || !signPub || !bytes(bk, 32) || !bytes(code, 16) || computerId(signPub) !== id) throw new PairingError('invalid')
  const urls = (q.get('urls') ?? '').split(',').filter(isDirectUrl)
  const cloud = q.get('cloud')
  if (cloud && !isCloudUrl(cloud)) throw new PairingError('invalid')
  if (!urls.length && !cloud) throw new PairingError('invalid')
  return { computer: { id, name: q.get('name') || 'My computer', signKey: sk, boxKey: bk, urls, cloud: cloud || null }, code }
}

function bytes(text: string, length: number): Uint8Array | null {
  try {
    const raw = unb64url(text)
    return raw.length === length ? raw : null
  } catch {
    return null
  }
}
