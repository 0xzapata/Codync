// Device side of the E2E channel crypto, protocol v1 (docs/reference/remote-relay.md §4-§7; host/src/remote/crypto.rs is the authority).
// Pure functions over bytes, built on @noble/*. Checked against docs/reference/fixtures/remote-relay-vectors.json.
// Labels are raw ASCII without a trailing NUL. Ed25519 signatures are canonical RFC 8032 (the host uses verify_strict).

import { chacha20poly1305 } from '@noble/ciphers/chacha.js'
import { ed25519, x25519 } from '@noble/curves/ed25519.js'
import { expand, extract } from '@noble/hashes/hkdf.js'
import { bytesToNumberLE } from '@noble/curves/utils.js'
import { sha256, sha512 } from '@noble/hashes/sha2.js'
import { b64url, concat, fromUtf8, unb64url, utf8 } from './relay-encoding.ts'

export interface SignKey {
  seed: Uint8Array
  pub: Uint8Array
}

export interface BoxKey {
  priv: Uint8Array
  pub: Uint8Array
}

/** One key per direction: the device seals with `d2h` and opens with `h2d`. */
export interface ChannelKeys {
  d2h: Uint8Array
  h2d: Uint8Array
}

export interface Welcome {
  ek: string
  sig: string
}

export const random = (n: number): Uint8Array => crypto.getRandomValues(new Uint8Array(n))

export function signKey(seed: Uint8Array = random(32)): SignKey {
  return { seed, pub: ed25519.getPublicKey(seed) }
}

export function boxKey(priv: Uint8Array = random(32)): BoxKey {
  return { priv, pub: x25519.getPublicKey(priv) }
}

export const sign = (key: SignKey, msg: Uint8Array): Uint8Array => ed25519.sign(msg, key.seed)

/** Ed25519 as the host's dalek `verify_strict` checks it. False on any bad signature or malformed input. */
export function verify(pub: Uint8Array, sig: Uint8Array, msg: Uint8Array): boolean {
  try {
    if (pub.length !== 32 || sig.length !== 64) return false
    const { Point } = ed25519
    // zip215 false: canonical encodings only. Small-order A or R is out (noble's own check covers only A, and it is cofactored).
    const A = Point.fromBytes(pub, false)
    const R = Point.fromBytes(sig.subarray(0, 32), false)
    if (A.isSmallOrder() || R.isSmallOrder()) return false
    const S = bytesToNumberLE(sig.subarray(32))
    const k = Point.Fn.create(bytesToNumberLE(sha512(concat(sig.subarray(0, 32), pub, msg))))
    // Uncofactored: [S]B == R + [k]A. multiplyUnsafe throws on S >= L (caught below), as dalek rejects a non-canonical S.
    return Point.BASE.multiplyUnsafe(S).equals(R.add(A.multiplyUnsafe(k)))
  } catch {
    return false
  }
}

/** X25519 that refuses an all-zero result (a low-order peer key). */
function dh(priv: Uint8Array, pub: Uint8Array): Uint8Array {
  const ss = x25519.getSharedSecret(priv, pub)
  if (ss.every((b) => b === 0)) throw new Error('all-zero shared secret')
  return ss
}

// MARK: identifiers (§3, §4)

export const cidRaw = (hostSignPub: Uint8Array): Uint8Array => sha256(hostSignPub).subarray(0, 16)
export const computerId = (hostSignPub: Uint8Array): string => b64url(cidRaw(hostSignPub))

/** `offerId` of a pairing code (§4.1). */
export const offerId = (code: Uint8Array): string => b64url(sha256(concat(utf8('codync/offer/v1'), code)).subarray(0, 16))

// MARK: SAS (§4)

export const sasCommit = (dk: Uint8Array, nD: Uint8Array): Uint8Array => sha256(concat(utf8('codync/sascommit/v1'), dk, nD))

/** The 6-digit code both screens show. */
export function sasCode(hostSignPub: Uint8Array, dk: Uint8Array, nD: Uint8Array, nH: Uint8Array): string {
  const h = sha256(concat(utf8('codync/sas/v2'), hostSignPub, dk, nD, nH))
  return String(new DataView(h.buffer, h.byteOffset).getUint32(0) % 1_000_000).padStart(6, '0')
}

// MARK: Codync-Sig (§5)

export function sigCanonical(method: string, authority: string, pathAndQuery: string, ts: number, nonce: string, body: Uint8Array): string {
  return ['codync-sig-v1', method.toUpperCase(), authority.toLowerCase(), pathAndQuery, String(ts), nonce, b64url(sha256(body))].join('\n')
}

export interface SignedRequest {
  method: string
  authority: string
  pathAndQuery: string
  body?: Uint8Array
  ts?: number
  nonce?: string
}

/** The `Codync-Sig` header value. */
export function signRequest(key: SignKey, req: SignedRequest): string {
  const ts = req.ts ?? Date.now()
  const nonce = req.nonce ?? b64url(random(16))
  const canonical = sigCanonical(req.method, req.authority, req.pathAndQuery, ts, nonce, req.body ?? new Uint8Array())
  return `v=1,kid=${b64url(key.pub)},ts=${ts},nonce=${nonce},sig=${b64url(sign(key, utf8(canonical)))}`
}

// MARK: handshake (§6.2)

/** What the device signs in `hello`. */
export const hs1Input = (cid: Uint8Array, dk: Uint8Array, ekD: Uint8Array, n: Uint8Array): Uint8Array =>
  concat(utf8('codync/hs1/v1'), cid, dk, ekD, n)

/** `TH`: what the host signs in `welcome`, and the HKDF salt. */
export const transcriptHash = (cid: Uint8Array, dk: Uint8Array, ekD: Uint8Array, n: Uint8Array, ekH: Uint8Array): Uint8Array =>
  sha256(concat(utf8('codync/hs2/v1'), cid, dk, ekD, n, ekH))

/** ECDH + HKDF. `ss` and `prk` are returned for the test vectors only: keep them out of app state. */
export function channelKeys(ekPriv: Uint8Array, peerEk: Uint8Array, th: Uint8Array): ChannelKeys & { ss: Uint8Array; prk: Uint8Array } {
  const ss = dh(ekPriv, peerEk)
  const prk = extract(sha256, ss, th)
  return {
    ss,
    prk,
    d2h: expand(sha256, prk, utf8('codync/d2h/v1'), 32),
    h2d: expand(sha256, prk, utf8('codync/h2d/v1'), 32),
  }
}

export interface DeviceHelloOptions {
  pair?: boolean
  eph?: BoxKey
  n?: Uint8Array
}

/** Builds `hello` with a fresh ephemeral key and nonce per connection; `finish(welcome)` verifies the pinned host and derives the keys. */
export function deviceHello(device: SignKey, hostSignPub: Uint8Array, opts: DeviceHelloOptions = {}) {
  const eph = opts.eph ?? boxKey()
  const n = opts.n ?? random(32)
  const cid = cidRaw(hostSignPub)
  const hello: Record<string, unknown> = {
    t: 'hello',
    v: 1,
    dk: b64url(device.pub),
    ek: b64url(eph.pub),
    n: b64url(n),
    sig: b64url(sign(device, hs1Input(cid, device.pub, eph.pub, n))),
  }
  if (opts.pair) hello.pair = true
  return {
    hello,
    finish(welcome: Welcome): ChannelKeys {
      const ekH = unb64url(welcome.ek)
      const th = transcriptHash(cid, device.pub, eph.pub, n, ekH)
      if (!verify(hostSignPub, unb64url(welcome.sig), th)) throw new Error("welcome signature doesn't verify")
      const { d2h, h2d } = channelKeys(eph.priv, ekH, th)
      return { d2h, h2d }
    },
  }
}

// MARK: sealed push (§6.7)

export function pushKey(ss: Uint8Array, cid: Uint8Array, pushPub: Uint8Array, epk: Uint8Array): Uint8Array {
  const prk = extract(sha256, ss, concat(utf8('codync/push/v1'), cid, pushPub, epk))
  return expand(sha256, prk, utf8('codync/push-key/v1'), 32)
}

/** Host side; the device uses it only for its own round-trip test. */
export function sealPush(hostSignPub: Uint8Array, pushPub: Uint8Array, plaintext: string, eph: BoxKey = boxKey()): string {
  const cid = cidRaw(hostSignPub)
  const key = pushKey(dh(eph.priv, pushPub), cid, pushPub, eph.pub)
  return b64url(concat(eph.pub, chacha20poly1305(key, new Uint8Array(12), cid).encrypt(utf8(plaintext))))
}

export function openPush(hostSignPub: Uint8Array, push: BoxKey, sealed: string): string {
  const bytes = unb64url(sealed)
  const cid = cidRaw(hostSignPub)
  const epk = bytes.subarray(0, 32)
  const key = pushKey(dh(push.priv, epk), cid, push.pub, epk)
  return fromUtf8(chacha20poly1305(key, new Uint8Array(12), cid).decrypt(bytes.subarray(32)))
}
