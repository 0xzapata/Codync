// One channel's frame layer (spec §6.3): chunking at 256 KiB, strictly consecutive counters per direction, reassembly caps.
// Frame text: {"t":"f","c":<counter>,"d":b64url(ciphertext||tag)}; plaintext = flag (0x00 last, 0x01 more) || chunk.

import { chacha20poly1305 } from '@noble/ciphers/chacha.js'
import type { ChannelKeys } from './relay-crypto.ts'
import { b64url, concat, fromUtf8, u64be, unb64url, utf8 } from './relay-encoding.ts'

/** Largest plaintext chunk in one frame. */
export const CHUNK = 256 * 1024
/** Reassembly caps (§6.3): what the host accepts from a device, and what a device accepts from the host. */
export const MAX_DEVICE_TO_HOST = 1024 * 1024
export const MAX_HOST_TO_DEVICE = 16 * 1024 * 1024
/** A channel is closed with `4011` and rekeyed before either counter reaches this (§3.5). */
export const REKEY_AT = 2 ** 32

const FLAG_LAST = 0x00
const FLAG_MORE = 0x01

/** `protocol`: wrong counter, bad tag or malformed frame (close 4002). `tooLarge`: over the cap (4013). `rekey`: counter exhausted (4011). */
export type FrameErrorKind = 'protocol' | 'tooLarge' | 'rekey'

export class FrameError extends Error {
  readonly kind: FrameErrorKind
  constructor(kind: FrameErrorKind, message: string) {
    super(message)
    this.name = 'FrameError'
    this.kind = kind
  }
}

const frameNonce = (c: number) => concat(new Uint8Array(4), u64be(c))
const frameAad = (c: number) => concat(utf8('codync/frame/v1'), u64be(c))

export function sealFrame(key: Uint8Array, c: number, last: boolean, chunk: Uint8Array): string {
  const plaintext = concat(new Uint8Array([last ? FLAG_LAST : FLAG_MORE]), chunk)
  return b64url(chacha20poly1305(key, frameNonce(c), frameAad(c)).encrypt(plaintext))
}

/** Throws `FrameError('protocol')` on a bad tag, a bad flag or malformed base64. */
export function openFrame(key: Uint8Array, c: number, d: string): { last: boolean; chunk: Uint8Array } {
  let pt: Uint8Array
  try {
    pt = chacha20poly1305(key, frameNonce(c), frameAad(c)).decrypt(unb64url(d))
  } catch {
    throw new FrameError('protocol', "frame doesn't decrypt")
  }
  if (pt[0] !== FLAG_LAST && pt[0] !== FLAG_MORE) throw new FrameError('protocol', 'bad frame flag')
  return { last: pt[0] === FLAG_LAST, chunk: pt.subarray(1) }
}

export interface FrameCodecOptions {
  sendKey: Uint8Array
  recvKey: Uint8Array
  /** Largest message `seal` accepts, in UTF-8 bytes. */
  maxSend: number
  /** Largest reassembled message `open` accepts, in UTF-8 bytes. */
  maxRecv: number
}

/** Both directions of one channel: counters, chunking and reassembly. */
export class FrameCodec {
  private sendC = 0
  private recvC = 0
  private parts: Uint8Array[] = []
  private buffered = 0
  private readonly opts: FrameCodecOptions

  constructor(opts: FrameCodecOptions) {
    this.opts = opts
  }

  /** The device end: seals with `d2h` (cap 1 MiB), opens with `h2d` (cap 16 MiB). */
  static device(keys: ChannelKeys): FrameCodec {
    return new FrameCodec({ sendKey: keys.d2h, recvKey: keys.h2d, maxSend: MAX_DEVICE_TO_HOST, maxRecv: MAX_HOST_TO_DEVICE })
  }

  /** One message as JSON frame texts of at most 256 KiB each; the counter advances only when every frame was made. */
  seal(message: string): string[] {
    const bytes = utf8(message)
    if (bytes.length > this.opts.maxSend) throw new FrameError('tooLarge', `message of ${bytes.length} bytes is over ${this.opts.maxSend}`)
    const count = Math.max(1, Math.ceil(bytes.length / CHUNK))
    if (this.sendC + count > REKEY_AT) throw new FrameError('rekey', 'send counter exhausted')
    const out: string[] = []
    for (let i = 0; i < count; i++) {
      const c = this.sendC + i
      const d = sealFrame(this.opts.sendKey, c, i === count - 1, bytes.subarray(i * CHUNK, (i + 1) * CHUNK))
      out.push(JSON.stringify({ t: 'f', c, d }))
    }
    this.sendC += count
    return out
  }

  /** The whole message once its last chunk arrived, else null. Any throw means: close the channel. */
  open(frameText: string): string | null {
    if (this.recvC >= REKEY_AT) throw new FrameError('rekey', 'receive counter exhausted')
    const frame = parseFrame(frameText)
    if (frame.c !== this.recvC) throw new FrameError('protocol', `frame counter ${frame.c}, expected ${this.recvC}`)
    const { last, chunk } = openFrame(this.opts.recvKey, frame.c, frame.d)
    this.recvC += 1
    if (this.buffered + chunk.length > this.opts.maxRecv) throw new FrameError('tooLarge', `message is over ${this.opts.maxRecv} bytes`)
    this.parts.push(chunk)
    this.buffered += chunk.length
    if (!last) return null
    const message = fromUtf8(concat(...this.parts))
    this.parts = []
    this.buffered = 0
    return message
  }
}

function parseFrame(text: string): { c: number; d: string } {
  let f: unknown
  try {
    f = JSON.parse(text)
  } catch {
    throw new FrameError('protocol', 'frame is not JSON')
  }
  const { t, c, d } = (f ?? {}) as Record<string, unknown>
  if (t !== 'f' || typeof c !== 'number' || !Number.isSafeInteger(c) || typeof d !== 'string') throw new FrameError('protocol', 'malformed frame')
  return { c, d }
}
