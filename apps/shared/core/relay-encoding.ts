// Byte helpers for the relay protocol (docs/reference/remote-relay.md §4-§7): base64url without padding, concat, u64 big-endian, UTF-8.

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

export const utf8 = (text: string): Uint8Array => encoder.encode(text)
export const fromUtf8 = (bytes: Uint8Array): string => decoder.decode(bytes)

// Table-driven: no argument spreading (Hermes' stack is small) and no regex passes over a megabyte string.
const CODES = Uint8Array.from(ALPHABET, (ch) => ch.charCodeAt(0))

export function b64url(bytes: Uint8Array): string {
  const full = bytes.length - (bytes.length % 3)
  const out = new Uint8Array(Math.ceil((bytes.length * 4) / 3))
  let o = 0
  for (let i = 0; i < full; i += 3) {
    const v = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!
    out[o++] = CODES[v >> 18]!
    out[o++] = CODES[(v >> 12) & 63]!
    out[o++] = CODES[(v >> 6) & 63]!
    out[o++] = CODES[v & 63]!
  }
  const rest = bytes.length - full
  if (rest) {
    const v = (bytes[full]! << 16) | ((rest === 2 ? bytes[full + 1]! : 0) << 8)
    out[o++] = CODES[v >> 18]!
    out[o++] = CODES[(v >> 12) & 63]!
    if (rest === 2) out[o++] = CODES[(v >> 6) & 63]!
  }
  return decoder.decode(out)
}

/** Strict: throws on padding, a foreign character, a bad length or non-zero trailing bits. */
export function unb64url(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) throw new Error('not base64url')
  // The last character of a partial group may only carry zero padding bits: "AB" is not the canonical form of any byte.
  const tail = s.length % 4
  if (tail && (ALPHABET.indexOf(s[s.length - 1]!) & (tail === 2 ? 0xf : 0x3)) !== 0) throw new Error('not canonical base64url')
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/** `c` is a safe integer counter (frames stay far below 2^53). */
export function u64be(c: number): Uint8Array {
  const out = new Uint8Array(8)
  new DataView(out.buffer).setBigUint64(0, BigInt(c))
  return out
}
