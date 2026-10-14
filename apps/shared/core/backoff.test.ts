import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Backoff } from './backoff.ts'

test('backoff doubles from 1 s to a 30 s cap with full jitter', () => {
  const top = new Backoff(() => 0.999999)
  assert.deepEqual([...Array(8)].map(() => top.next()), [999, 1999, 3999, 7999, 15999, 29999, 29999, 29999])
  const low = new Backoff(() => 0)
  assert.deepEqual([low.next(), low.next(), low.next()], [0, 0, 0])
  const mid = new Backoff(() => 0.5)
  assert.deepEqual([mid.next(), mid.next(), mid.next()], [500, 1000, 2000])
})

test('a connection that stayed up for more than 60 s resets the backoff', () => {
  const b = new Backoff(() => 0.999999)
  b.next()
  b.next()
  b.next()
  assert.equal(b.next(60_000), 7999)
  assert.equal(b.next(60_001), 999)
  b.next()
  b.reset()
  assert.equal(b.next(), 999)
})
