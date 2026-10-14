// docs/reference/fixtures/remote-relay-vectors.json, field by field, through the device-side channel crypto.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { FrameCodec, FrameError, MAX_DEVICE_TO_HOST, MAX_HOST_TO_DEVICE, openFrame, sealFrame } from './frame-codec.ts'
import * as rc from './relay-crypto.ts'
import { b64url, concat, unb64url, utf8 } from './relay-encoding.ts'

const V = JSON.parse(readFileSync(new URL('../../../docs/reference/fixtures/remote-relay-vectors.json', import.meta.url), 'utf8'))
const u = unb64url

const hostSign = rc.signKey(u(V.keys.hostSignSeed))
const device = rc.signKey(u(V.keys.deviceSignSeed))
const cid = rc.cidRaw(hostSign.pub)
const h = V.handshake
const ekD = rc.boxKey(u(h.deviceEphPriv))
const ekH = rc.boxKey(u(h.hostEphPriv))
const n = u(h.n)
const keys = { d2h: u(h.kD2H), h2d: u(h.kH2D) }
const deviceCodec = () => FrameCodec.device(keys)
// The host's end of the same channel, to play the other side.
const hostCodec = () => new FrameCodec({ sendKey: keys.h2d, recvKey: keys.d2h, maxSend: MAX_HOST_TO_DEVICE, maxRecv: MAX_DEVICE_TO_HOST })

test('keys', () => {
  assert.equal(b64url(hostSign.pub), V.keys.hostSignPub)
  assert.equal(b64url(rc.boxKey(u(V.keys.hostBoxPriv)).pub), V.keys.hostBoxPub)
  assert.equal(b64url(device.pub), V.keys.deviceSignPub)
  assert.equal(rc.computerId(hostSign.pub), V.keys.computerId)
})

describe('handshake', () => {
  test('matches every intermediate value', () => {
    assert.equal(b64url(ekD.pub), h.deviceEphPub)
    assert.equal(b64url(ekH.pub), h.hostEphPub)
    const hs1 = rc.hs1Input(cid, device.pub, ekD.pub, n)
    assert.equal(b64url(hs1), h.hs1SignInput)
    assert.equal(b64url(rc.sign(device, hs1)), h.hs1Sig)
    const th = rc.transcriptHash(cid, device.pub, ekD.pub, n, ekH.pub)
    assert.equal(b64url(th), h.transcriptHash)
    assert.equal(b64url(rc.sign(hostSign, th)), h.hs2Sig)
    const k = rc.channelKeys(ekD.priv, ekH.pub, th)
    assert.equal(b64url(k.ss), h.sharedSecret)
    assert.equal(b64url(k.prk), h.prk)
    assert.equal(b64url(k.d2h), h.kD2H)
    assert.equal(b64url(k.h2d), h.kH2D)
  })

  test('deviceHello then finish derives the vector keys from the vector welcome', () => {
    const d = rc.deviceHello(device, hostSign.pub, { eph: ekD, n })
    assert.deepEqual(d.hello, { t: 'hello', v: 1, dk: V.keys.deviceSignPub, ek: h.deviceEphPub, n: h.n, sig: h.hs1Sig })
    const k = d.finish({ ek: h.hostEphPub, sig: h.hs2Sig })
    assert.equal(b64url(k.d2h), h.kD2H)
    assert.equal(b64url(k.h2d), h.kH2D)
    assert.equal(rc.deviceHello(device, hostSign.pub, { pair: true }).hello.pair, true)
  })

  test('a fresh hello uses a new ephemeral key and nonce', () => {
    const a = rc.deviceHello(device, hostSign.pub).hello
    const b = rc.deviceHello(device, hostSign.pub).hello
    assert.notEqual(a.ek, b.ek)
    assert.notEqual(a.n, b.n)
  })

  test('rejects a welcome signed by another key', () => {
    const d = rc.deviceHello(device, hostSign.pub, { eph: ekD, n })
    const th = rc.transcriptHash(cid, device.pub, ekD.pub, n, ekH.pub)
    const forged = b64url(rc.sign(rc.signKey(), th))
    assert.throws(() => d.finish({ ek: h.hostEphPub, sig: forged }), /welcome signature/)
  })

  test('rejects a welcome with another host ephemeral key', () => {
    const d = rc.deviceHello(device, hostSign.pub, { eph: ekD, n })
    assert.throws(() => d.finish({ ek: b64url(rc.boxKey().pub), sig: h.hs2Sig }), /welcome signature/)
  })

  test('rejects an all-zero shared secret', () => {
    assert.throws(() => rc.channelKeys(ekD.priv, new Uint8Array(32), new Uint8Array(32)))
  })
})

describe('frames', () => {
  for (const f of V.frames) {
    test(`${f.dir} c=${f.c} final=${f.final}`, () => {
      const key = f.dir === 'd2h' ? keys.d2h : keys.h2d
      assert.equal(b64url(concat(new Uint8Array([f.final ? 0 : 1]), utf8(f.message))), f.plaintext)
      assert.equal(sealFrame(key, f.c, f.final, utf8(f.message)), f.d)
      const opened = openFrame(key, f.c, f.d)
      assert.equal(opened.last, f.final)
      assert.equal(new TextDecoder().decode(opened.chunk), f.message)
    })
  }

  test('FrameCodec reproduces the vector frames in both directions, including the unfinished chunk', () => {
    const [d0, h0, d1] = V.frames
    const dev = deviceCodec()
    assert.deepEqual(JSON.parse(dev.seal(d0.message)[0]!), { t: 'f', c: 0, d: d0.d })
    assert.equal(dev.open(JSON.stringify({ t: 'f', c: 0, d: h0.d })), h0.message)
    const host = hostCodec()
    assert.equal(host.open(JSON.stringify({ t: 'f', c: 0, d: d0.d })), d0.message)
    assert.equal(host.open(JSON.stringify({ t: 'f', c: 1, d: d1.d })), null)
  })

  test('chunks at 256 KiB and reassembles', () => {
    const big = JSON.stringify({ id: 9, m: 'send', b: { text: 'x'.repeat(600 * 1024) } })
    const frames = deviceCodec().seal(big)
    assert.equal(frames.length, 3)
    const host = hostCodec()
    assert.deepEqual([host.open(frames[0]!), host.open(frames[1]!)], [null, null])
    assert.equal(host.open(frames[2]!), big)
  })

  test('multi-byte text survives a chunk boundary', () => {
    const text = '界'.repeat(100_000)
    const frames = deviceCodec().seal(text)
    assert.equal(frames.length, 2)
    const host = hostCodec()
    host.open(frames[0]!)
    assert.equal(host.open(frames[1]!), text)
  })

  test('counters run on across messages, and an empty message is one frame', () => {
    const dev = deviceCodec()
    const host = hostCodec()
    for (const m of ['', 'a', 'b']) assert.equal(host.open(dev.seal(m)[0]!), m)
    assert.equal(JSON.parse(dev.seal('c')[0]!).c, 3)
  })

  test('a tampered tag throws', () => {
    const frame = JSON.parse(deviceCodec().seal('hello')[0]!)
    const bytes = u(frame.d)
    bytes[bytes.length - 1]! ^= 1
    assert.throws(
      () => hostCodec().open(JSON.stringify({ ...frame, d: b64url(bytes) })),
      (e) => e instanceof FrameError && e.kind === 'protocol',
    )
  })

  test('an out-of-order or replayed counter throws', () => {
    const dev = deviceCodec()
    const [first] = dev.seal('one')
    const [second] = dev.seal('two')
    assert.throws(() => hostCodec().open(second!), (e) => e instanceof FrameError && e.kind === 'protocol')
    const host = hostCodec()
    host.open(first!)
    assert.throws(() => host.open(first!), (e) => e instanceof FrameError && e.kind === 'protocol')
  })

  test('the wrong direction key throws', () => {
    assert.throws(() => deviceCodec().open(deviceCodec().seal('x')[0]!), FrameError)
  })

  test('malformed frame text throws', () => {
    for (const bad of ['nope', '{}', '{"t":"x","c":0,"d":""}', '{"t":"f","c":"0","d":""}', '{"t":"f","c":0}']) {
      assert.throws(() => deviceCodec().open(bad), FrameError)
    }
  })

  test('a message over the send cap throws and leaves the counter alone', () => {
    const dev = deviceCodec()
    assert.throws(() => dev.seal('x'.repeat(MAX_DEVICE_TO_HOST + 1)), (e) => e instanceof FrameError && e.kind === 'tooLarge')
    assert.equal(JSON.parse(dev.seal('x')[0]!).c, 0)
    assert.equal(dev.seal('x'.repeat(MAX_DEVICE_TO_HOST)).length, 4)
  })

  test('a reassembled message over the receive cap throws', () => {
    const frames = hostCodec().seal('x'.repeat(300 * 1024))
    const device = new FrameCodec({ sendKey: keys.d2h, recvKey: keys.h2d, maxSend: MAX_DEVICE_TO_HOST, maxRecv: 300 * 1024 - 1 })
    assert.equal(device.open(frames[0]!), null)
    assert.throws(() => device.open(frames[1]!), (e) => e instanceof FrameError && e.kind === 'tooLarge')
  })
})

describe('SAS, offer, request signature, push', () => {
  test('sas', () => {
    const nD = u(V.sas.deviceNonce)
    const nH = u(V.sas.hostNonce)
    assert.equal(b64url(rc.sasCommit(device.pub, nD)), V.sas.commit)
    assert.equal(rc.sasCode(hostSign.pub, device.pub, nD, nH), V.sas.code)
  })

  test('pairing offer id', () => {
    assert.equal(rc.offerId(u(V.pairing.code)), V.pairing.offerId)
  })

  test('Codync-Sig canonical string, signature and header', () => {
    const r = V.requestSig
    const canonical = rc.sigCanonical(r.method, r.authority, r.pathAndQuery, r.ts, r.nonce, new Uint8Array())
    assert.equal(canonical, r.canonical)
    assert.equal(b64url(rc.sign(device, utf8(canonical))), r.sig)
    const req = { method: r.method, authority: r.authority, pathAndQuery: r.pathAndQuery, ts: r.ts, nonce: r.nonce }
    assert.equal(`Codync-Sig: ${rc.signRequest(device, req)}`, r.header)
    // Method and authority are normalised; the body hash binds the body.
    assert.equal(rc.signRequest(device, { ...req, method: 'get', authority: r.authority.toUpperCase() }), rc.signRequest(device, req))
    assert.notEqual(rc.signRequest(device, { ...req, body: new Uint8Array([1]) }), rc.signRequest(device, req))
  })

  test('push opens the sealed vector and round-trips', () => {
    const p = V.push
    const push = rc.boxKey(u(p.pushPriv))
    assert.equal(b64url(push.pub), p.pushPub)
    assert.equal(b64url(rc.pushKey(u(p.sharedSecret), cid, push.pub, u(p.ephPub))), p.key)
    assert.equal(rc.openPush(hostSign.pub, push, p.sealed), p.plaintext)
    assert.equal(rc.sealPush(hostSign.pub, push.pub, p.plaintext, rc.boxKey(u(p.ephPriv))), p.sealed)
    assert.equal(rc.openPush(hostSign.pub, push, rc.sealPush(hostSign.pub, push.pub, '{"title":"t","body":"界"}')), '{"title":"t","body":"界"}')
  })

  test('push bound to the computer: another host key fails to open', () => {
    assert.throws(() => rc.openPush(rc.signKey().pub, rc.boxKey(u(V.push.pushPriv)), V.push.sealed))
  })
})

// Skipped on purpose, one reason each.
test.skip('mailbox: the device does not seal mailbox items in this slice (the Worker and host own that vector)')
test.skip('claim: host-side only (the host signs it, the cloud verifies it)')
test.skip('acl: host- and cloud-side only (the host signs it, the relay parses it)')

describe('base64url', () => {
  test('is strict', () => {
    assert.deepEqual(unb64url('AA'), new Uint8Array([0]))
    assert.deepEqual(unb64url(''), new Uint8Array())
    for (let len = 0; len < 40; len++) {
      const bytes = rc.random(len)
      assert.equal(b64url(bytes), Buffer.from(bytes).toString('base64url'))
      assert.deepEqual(unb64url(b64url(bytes)), bytes)
    }
    for (const bad of ['AB', 'AA==', 'A+', 'A/', 'AAAAA', 'AAA=', 'A B']) assert.throws(() => unb64url(bad), Error, bad)
  })
})
