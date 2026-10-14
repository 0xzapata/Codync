import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HostError } from './host-client.ts'
import { MAX_CALLS, RpcMux } from './rpc-mux.ts'

function attached() {
  const wire: { id: number; m?: string }[] = []
  const mux = new RpcMux()
  mux.attach((message) => wire.push(JSON.parse(message)))
  return { mux, wire }
}

test('a keepalive probe takes a slot: 32 calls after it put at most 32 requests on the wire', () => {
  const { mux, wire } = attached()
  mux.probe()
  for (let i = 0; i < MAX_CALLS; i++) void mux.call('slow', i, 60_000).catch(() => {})
  assert.equal(wire.length, MAX_CALLS, 'the probe and 31 calls; the 32nd waits')
  assert.equal(wire[0]!.m, 'usage')
  mux.handle(JSON.stringify({ id: wire[0]!.id, ok: {} }))
  assert.equal(wire.length, MAX_CALLS + 1, 'the answer to the probe frees its slot')
  mux.detach(HostError.unreachable())
})

test('a probe nobody answers is dropped without an unhandled rejection; with no channel it sends nothing', async () => {
  const idle = new RpcMux()
  idle.probe()
  const wire: string[] = []
  idle.attach((message) => wire.push(message))
  assert.deepEqual(wire, [])
  const { mux } = attached()
  mux.probe()
  mux.detach(HostError.unreachable())
  await new Promise((resolve) => setImmediate(resolve))
})
