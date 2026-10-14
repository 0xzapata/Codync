// Not a test: seals and opens 16 MiB through FrameCodec and prints MB/s.
// Node: node --experimental-strip-types relay-bench.ts. Hermes: bundle with esbuild (--format=iife --target=es2020) and run the bytecode.
// The 16 MiB message is a host -> device one (the cap that fits it); the device end opens it, so seal and open use the real keys.

import { FrameCodec, MAX_DEVICE_TO_HOST, MAX_HOST_TO_DEVICE } from './frame-codec.ts'

declare const performance: { now(): number }
declare function print(...data: unknown[]): void
declare const process: { stdout: { write(text: string): void } } | undefined

const MIB = 1024 * 1024
const key1 = new Uint8Array(32).fill(1)
const key2 = new Uint8Array(32).fill(2)
const host = new FrameCodec({ sendKey: key1, recvKey: key2, maxSend: MAX_HOST_TO_DEVICE, maxRecv: MAX_DEVICE_TO_HOST })
const device = new FrameCodec({ sendKey: key2, recvKey: key1, maxSend: MAX_DEVICE_TO_HOST, maxRecv: MAX_HOST_TO_DEVICE })
const message = 'x'.repeat(16 * MIB)

const t0 = performance.now()
const frames = host.seal(message)
const t1 = performance.now()
let opened: string | null = null
for (const f of frames) opened = device.open(f)
const t2 = performance.now()
if (opened !== message) throw new Error('round trip mismatch')

const mbps = (ms: number) => ((16 / ms) * 1000).toFixed(1)
const line = `16 MiB in ${frames.length} frames: seal ${mbps(t1 - t0)} MB/s (${(t1 - t0).toFixed(0)} ms), open ${mbps(t2 - t1)} MB/s (${(t2 - t1).toFixed(0)} ms)`
if (typeof process !== 'undefined') process.stdout.write(`${line}\n`)
else print(line)
