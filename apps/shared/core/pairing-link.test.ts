import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PairingError, parsePairingLink, type PairingProblem } from './pairing-link.ts'
import { cidRaw, computerId, signKey } from './relay-crypto.ts'
import { b64url } from './relay-encoding.ts'

const sk = b64url(signKey(new Uint8Array(32).fill(1)).pub)
const id = computerId(signKey(new Uint8Array(32).fill(1)).pub)
const bk = b64url(new Uint8Array(32).fill(2))
const code = b64url(new Uint8Array(16).fill(3))
const good = { v: '3', name: 'Kevin%27s%20Mac', id, sk, bk, code, urls: 'http%3A%2F%2F10.0.0.5%3A19222%2Chttp%3A%2F%2Fmac.tail.ts.net%3A19222', cloud: 'https%3A%2F%2Fapi.codync.dev' }

const link = (over: Record<string, string | null> = {}, scheme = 'codync') =>
  `${scheme}://pair?` + Object.entries({ ...good, ...over }).filter(([, v]) => v !== null).map(([k, v]) => `${k}=${v}`).join('&')

const problem = (text: string, scheme = 'codync'): PairingProblem | null => {
  try {
    parsePairingLink(text, scheme)
    return null
  } catch (error) {
    assert.ok(error instanceof PairingError)
    return error.problem
  }
}

test('a good link gives the computer and the code', () => {
  const parsed = parsePairingLink(`  ${link()}\n`, 'codync')
  assert.deepEqual(parsed.computer, {
    id, name: "Kevin's Mac", signKey: sk, boxKey: bk, urls: ['http://10.0.0.5:19222', 'http://mac.tail.ts.net:19222'], cloud: 'https://api.codync.dev',
  })
  assert.equal(parsed.code, code)
  assert.equal(cidRaw(new Uint8Array(32)).length, 16)
})

test('the dev scheme parses only for the dev app', () => {
  assert.equal(parsePairingLink(link({}, 'codync-dev'), 'codync-dev').computer.id, id)
  assert.equal(problem(link({}, 'codync-dev')), 'notPairingLink')
  assert.equal(problem(link()  , 'codync-dev'), 'notPairingLink')
})

test('not a pairing link', () => {
  assert.equal(problem('hello'), 'notPairingLink')
  assert.equal(problem('https://pair?v=3'), 'notPairingLink')
  assert.equal(problem('codync://other?v=3'), 'notPairingLink')
})

test('v other than 3 means an outdated host', () => {
  assert.equal(problem(link({ v: '2' })), 'outdatedHost')
  assert.equal(problem(link({ v: null })), 'outdatedHost')
})

test('a bad id, key or code is invalid', () => {
  assert.equal(problem(link({ id: b64url(new Uint8Array(16)) })), 'invalid')
  assert.equal(problem(link({ id: null })), 'invalid')
  assert.equal(problem(link({ sk: b64url(new Uint8Array(31)) })), 'invalid')
  assert.equal(problem(link({ bk: 'not*base64' })), 'invalid')
  assert.equal(problem(link({ code: b64url(new Uint8Array(15)) })), 'invalid')
  assert.equal(problem(link({ name: '%E0%A4%A' })), 'invalid')
})

test('it needs a direct address or a cloud', () => {
  assert.equal(problem(link({ urls: null, cloud: null })), 'invalid')
  assert.equal(problem(link({ urls: 'ftp%3A%2F%2Fx%2Cnot-a-url', cloud: null })), 'invalid')
  assert.equal(parsePairingLink(link({ urls: null }), 'codync').computer.urls.length, 0)
  assert.equal(parsePairingLink(link({ cloud: null }), 'codync').computer.cloud, null)
})

test('an http cloud is rejected', () => {
  assert.equal(problem(link({ cloud: 'http%3A%2F%2Fapi.codync.dev' })), 'invalid')
  assert.equal(problem(link({ cloud: 'https%3A%2F%2F' })), 'invalid')
})

test('the name defaults', () => {
  assert.equal(parsePairingLink(link({ name: null }), 'codync').computer.name, 'My computer')
  assert.equal(parsePairingLink(link({ name: '' }), 'codync').computer.name, 'My computer')
})
