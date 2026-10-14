import assert from 'node:assert/strict'
import { test } from 'node:test'
import { outcomeForClose, outcomeForReject } from './channel-state.ts'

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
