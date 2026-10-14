import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Backoff } from './backoff.ts'
import { outcomeForClose, outcomeForReject } from './channel-state.ts'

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

test('close codes', () => {
  const why = (code: number) => {
    const o = outcomeForClose(code)
    return o.kind === 'stop' ? `stop:${o.why}` : o.kind
  }
  assert.equal(why(4001), 'stop:unauthorized')
  assert.equal(why(4003), 'stop:revoked')
  assert.equal(why(4400), 'stop:upgradeRequired')
  assert.equal(why(4410), 'stop:closed')
  assert.equal(why(4100), 'again')
  assert.equal(why(4011), 'again')
  for (const code of [1000, 1006, 1011, 4002, 4008, 4009, 4013, 4004, 1001]) assert.equal(why(code), 'retry', String(code))
})

test('plaintext rejects', () => {
  assert.deepEqual(outcomeForReject('revoked', 'gone'), { kind: 'stop', why: 'revoked', message: 'gone' })
  assert.equal(outcomeForReject('unsupportedVersion', '')?.kind, 'stop')
  assert.equal(outcomeForReject('leaseExpired', 'later')?.kind, 'retry')
  assert.equal(outcomeForReject('rateLimited', 'x'), null)
  assert.equal(outcomeForReject(undefined, undefined), null)
})
