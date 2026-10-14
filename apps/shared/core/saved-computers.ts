// The paired computers as this device keeps them (storage key `codync.computers.v1`). Port of the Pairing/Computer
// `isConsistent` check: whatever storage hands back is untrusted, so a damaged list loads what is valid and never throws.

import { isCloudUrl, isDirectUrl } from './channel-url.ts'
import type { Computer } from './models.ts'
import { computerId } from './relay-crypto.ts'
import { unb64url } from './relay-encoding.ts'

export const COMPUTERS_KEY = 'codync.computers.v1'

function key32(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    return unb64url(value).length === 32
  } catch {
    return false
  }
}

function parseSaved(item: unknown): Computer | null {
  if (typeof item !== 'object' || item === null) return null
  const c = item as Record<string, unknown>
  if (typeof c.id !== 'string' || !key32(c.signKey) || c.id !== computerId(unb64url(c.signKey))) return null
  if (!key32(c.boxKey)) return null
  const cloud = typeof c.cloud === 'string' && isCloudUrl(c.cloud) ? c.cloud : null
  const urls = Array.isArray(c.urls) ? c.urls.filter((u): u is string => typeof u === 'string' && isDirectUrl(u)) : []
  const out: Computer = {
    id: c.id,
    name: typeof c.name === 'string' && c.name ? c.name : 'My computer',
    signKey: c.signKey,
    boxKey: c.boxKey,
    urls,
    cloud,
  }
  if (typeof c.device === 'string') out.device = c.device
  if (typeof c.color === 'string') out.color = c.color
  return out
}

/** The valid entries of a saved list, in saved order; the first of a repeated id wins. */
export function parseSavedComputers(text: string): Computer[] {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return []
  }
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: Computer[] = []
  for (const item of raw) {
    const computer = parseSaved(item)
    if (computer && !seen.has(computer.id)) {
      seen.add(computer.id)
      out.push(computer)
    }
  }
  return out
}
