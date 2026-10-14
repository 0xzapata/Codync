import assert from 'node:assert/strict'
import { test } from 'node:test'
import { b64url } from './relay-encoding.ts'
import { parseSavedComputers } from './saved-computers.ts'
import { BOX_KEY, computer, ID, SIGN_KEY } from './fake-host.ts'

const good = computer({ urls: ['http://127.0.0.1:19222'], cloud: 'https://api.example.com', color: 'blue', device: 'laptop' })
const parse = (value: unknown) => parseSavedComputers(JSON.stringify(value))

test('a valid list loads as saved', () => {
  const other = computer({ id: 'x'.repeat(22) })
  assert.deepEqual(parse([good]), [good])
  assert.equal(parse([good, other]).length, 1, 'the second id is not the id of its sign key')
})

test('a damaged entry is dropped and the rest load', () => {
  const list = parse([null, 'text', { ...good, signKey: 'AAAA' }, { ...good, boxKey: b64url(new Uint8Array(31)) }, { ...good, id: ID.replace(/.$/, ID.endsWith('A') ? 'B' : 'A') }, good])
  assert.deepEqual(list, [good])
})

test('addresses are filtered, an http cloud and a non-string color are dropped', () => {
  const [c] = parse([{ ...good, urls: ['http://h:1', 'ftp://h', 7, 'nope'], cloud: 'http://insecure.example', color: 3, device: 4 }])
  assert.deepEqual(c, { id: ID, name: 'Studio', signKey: SIGN_KEY, boxKey: BOX_KEY, urls: ['http://h:1'], cloud: null })
})

test('garbage, a non-list and a repeated id never throw', () => {
  for (const text of ['', 'not json', '{}', 'null', '7']) assert.deepEqual(parseSavedComputers(text), [])
  assert.deepEqual(parse([good, { ...good, name: 'Again' }]), [good], 'the first of a repeated id wins')
})
