// Regression tests for the crypto review (reports/crypto-review.md): frame reassembly and size caps, strict Ed25519.
// Each defect has a test that fails against the code before its fix; the cases that pass either way pin behaviour the fix must keep.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { ED25519_TORSION_SUBGROUP, ed25519 } from '@noble/curves/ed25519.js'
import { bytesToNumberLE, numberToBytesLE } from '@noble/curves/utils.js'
import { sha512 } from '@noble/hashes/sha2.js'
import { CHUNK, FrameCodec, FrameError, MAX_DEVICE_TO_HOST, MAX_HOST_TO_DEVICE, openFrame, sealFrame } from './frame-codec.ts'
import * as rc from './relay-crypto.ts'
import { b64url, concat, unb64url } from './relay-encoding.ts'

const V = JSON.parse(readFileSync(new URL('../../../docs/reference/fixtures/remote-relay-vectors.json', import.meta.url), 'utf8'))
const keys = { d2h: unb64url(V.handshake.kD2H), h2d: unb64url(V.handshake.kH2D) }
// The host's end of the channel seals frames by hand here; the device end under test opens them.
const device = (maxRecv = MAX_HOST_TO_DEVICE) => new FrameCodec({ sendKey: keys.d2h, recvKey: keys.h2d, maxSend: MAX_DEVICE_TO_HOST, maxRecv })
const frame = (c: number, last: boolean, chunk: Uint8Array) => JSON.stringify({ t: 'f', c, d: sealFrame(keys.h2d, c, last, chunk) })
const tooLarge = (e: unknown) => e instanceof FrameError && e.kind === 'tooLarge'

describe('reassembly', () => {
  test('empty MORE frames are rejected at the first one, not accumulated', () => {
    const dev = device()
    assert.throws(() => dev.open(frame(0, false, new Uint8Array())), (e) => e instanceof FrameError && e.kind === 'protocol')
  })

  test('150000 one-byte chunks reassemble at exactly the cap, no RangeError', () => {
    const cap = 150_000
    const dev = device(cap)
    for (let c = 0; c < cap - 1; c++) assert.equal(dev.open(frame(c, false, new Uint8Array([97]))), null)
    assert.equal(dev.open(frame(cap - 1, true, new Uint8Array([97]))), 'a'.repeat(cap))
  })

  test('one byte over the cap is tooLarge', () => {
    const dev = device(3)
    for (let c = 0; c < 3; c++) assert.equal(dev.open(frame(c, false, new Uint8Array([97]))), null)
    assert.throws(() => dev.open(frame(3, true, new Uint8Array([97]))), tooLarge)
  })

  test('a message after a message does not see the previous bytes', () => {
    const dev = device()
    assert.equal(dev.open(frame(0, true, new TextEncoder().encode('first message'))), 'first message')
    assert.equal(dev.open(frame(1, true, new TextEncoder().encode('2nd'))), '2nd')
  })
})

describe('frame size', () => {
  test('d decoding to 16 MiB + 1 bytes is rejected as tooLarge before decryption', () => {
    const d = b64url(new Uint8Array(MAX_HOST_TO_DEVICE + 1))
    assert.throws(() => device().open(JSON.stringify({ t: 'f', c: 0, d })), tooLarge)
    // Not even base64: only a length check, made before decoding, can call this tooLarge (decoding would say protocol).
    assert.throws(() => openFrame(keys.h2d, 0, '!'.repeat(d.length)), tooLarge)
  })

  test('frame text far over a frame is tooLarge before JSON.parse', () => {
    const text = JSON.stringify({ t: 'f', c: 0, d: '', pad: 'x'.repeat(1024 * 1024) })
    assert.throws(() => device().open(text), tooLarge)
  })

  test('a valid frame with a 262145-byte chunk is rejected, one with 262144 bytes is not', () => {
    assert.throws(() => device().open(frame(0, true, new Uint8Array(CHUNK + 1))), tooLarge)
    assert.throws(() => openFrame(keys.h2d, 0, sealFrame(keys.h2d, 0, true, new Uint8Array(CHUNK + 1))), tooLarge)
    assert.equal(device().open(frame(0, true, new Uint8Array(CHUNK))), '\0'.repeat(CHUNK))
  })
})

describe('Ed25519 verify_strict', () => {
  const hostPub = unb64url(V.keys.hostSignPub)
  const th = unb64url(V.handshake.transcriptHash)
  const L = ed25519.Point.Fn.ORDER
  const T8 = ed25519.Point.fromHex(ED25519_TORSION_SUBGROUP[1]!)
  const secret = ed25519.utils.getExtendedPublicKey(unb64url(V.keys.hostSignSeed)).scalar
  const k = (R: Uint8Array, A: Uint8Array, m: Uint8Array) => ed25519.Point.Fn.create(bytesToNumberLE(sha512(concat(R, A, m))))
  const sigOf = (R: Uint8Array, S: bigint) => concat(R, numberToBytesLE(S, 32))

  test('every vector signature still verifies', () => {
    assert.ok(rc.verify(hostPub, unb64url(V.handshake.hs2Sig), th))
    assert.ok(rc.verify(unb64url(V.keys.deviceSignPub), unb64url(V.handshake.hs1Sig), unb64url(V.handshake.hs1SignInput)))
    const r = V.requestSig
    const canonical = new TextEncoder().encode(r.canonical)
    assert.ok(rc.verify(unb64url(V.keys.deviceSignPub), unb64url(r.sig), canonical))
  })

  test('the review signature with an identity R is rejected', () => {
    const sig = unb64url('AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABBCZgqyPTJMoelHmxe5_DlzUw9t9Ylc9g6QQyfdusJBQ')
    assert.equal(rc.verify(hostPub, sig, th), false)
  })

  test('a small-order public key is rejected even when the equation holds', () => {
    // A = identity, R = [r]B, S = r: [S]B == R + [k]A for any message.
    const r = 12345n
    const sig = sigOf(ed25519.Point.BASE.multiply(r).toBytes(), r)
    for (const h of ED25519_TORSION_SUBGROUP) assert.equal(rc.verify(Buffer.from(h, 'hex'), sig, th), false, h)
  })

  test('a mixed-torsion R that only the cofactored equation accepts is rejected', () => {
    const r = 987654321n
    const R = ed25519.Point.BASE.multiply(r).add(T8).toBytes()
    const sig = sigOf(R, (r + k(R, hostPub, th) * secret) % L)
    assert.equal(rc.verify(hostPub, sig, th), false)
  })

  test('S >= L, a wrong message and malformed lengths are rejected', () => {
    const sig = unb64url(V.handshake.hs2Sig)
    const S = bytesToNumberLE(sig.subarray(32))
    assert.equal(rc.verify(hostPub, sigOf(sig.subarray(0, 32), S + L), th), false)
    assert.equal(rc.verify(hostPub, sig, new Uint8Array(32)), false)
    assert.equal(rc.verify(hostPub, sig.subarray(1), th), false)
    assert.equal(rc.verify(hostPub.subarray(1), sig, th), false)
  })
})
