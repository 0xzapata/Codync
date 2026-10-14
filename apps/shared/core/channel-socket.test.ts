import assert from 'node:assert/strict'
import { test } from 'node:test'
import { refusedStatus, webSocketFactory, type WebSocketCtor, type WebSocketLike } from './channel-socket.ts'

class FakeWs implements WebSocketLike {
  static last: FakeWs
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: ((event: { code: number; reason: string }) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  sent: string[] = []
  closed: number[] = []
  args: unknown[]
  constructor(...args: unknown[]) {
    this.args = args
    FakeWs.last = this
  }
  send(text: string) {
    this.sent.push(text)
  }
  close(code?: number) {
    if (code === 1011) throw new Error('InvalidAccessError')
    this.closed.push(code ?? 1005)
  }
}
const factory = webSocketFactory(FakeWs as unknown as WebSocketCtor)

test('headers go in React Native\'s third argument; none means a plain constructor call', () => {
  factory('wss://x/relay', { 'Codync-Sig': 'v=1' })
  assert.deepEqual(FakeWs.last.args, ['wss://x/relay', undefined, { headers: { 'Codync-Sig': 'v=1' } }])
  factory('ws://h:1/channel?v=1')
  assert.deepEqual(FakeWs.last.args, ['ws://h:1/channel?v=1'])
})

test('sends wait for the socket to open, in order', () => {
  const socket = factory('ws://h:1')
  const ws = FakeWs.last
  socket.send('a')
  socket.send('b')
  assert.deepEqual(ws.sent, [])
  ws.onopen?.()
  socket.send('c')
  assert.deepEqual(ws.sent, ['a', 'b', 'c'])
})

test('text messages and closes reach the owner; binary is ignored; unsendable close codes become 1000', () => {
  const socket = factory('ws://h:1')
  const ws = FakeWs.last
  const got: string[] = []
  const closes: [number, string][] = []
  socket.onMessage = (t) => got.push(t)
  socket.onClose = (c, r) => closes.push([c, r])
  ws.onmessage?.({ data: 'hi' })
  ws.onmessage?.({ data: new Uint8Array(2) })
  ws.onerror?.({})
  ws.onclose?.({ code: 4003, reason: 'revoked' })
  assert.deepEqual(got, ['hi'])
  assert.deepEqual(closes, [[4003, 'revoked']])
  socket.close(4001)
  socket.close(1011)
  socket.close(1000)
  assert.deepEqual(ws.closed, [4001, 1000, 1000]) // 1011 is sent as 1000
})

const OKHTTP = "Expected HTTP 101 response but was '403 Forbidden'"

test('the refused status is read from the OkHttp reason, and from nothing else', () => {
  assert.equal(refusedStatus(OKHTTP), 403)
  assert.equal(refusedStatus("Expected HTTP 101 response but was '426 Upgrade Required'"), 426)
  assert.equal(refusedStatus('Failed to connect to /10.0.0.2:19222'), undefined)
  assert.equal(refusedStatus(''), undefined)
})

test('a failed connect carries the refused status to the owner; a peer close frame does not', () => {
  const socket = factory('wss://x/relay', { 'Codync-Sig': 'v=1' })
  const ws = FakeWs.last
  const closes: unknown[][] = []
  socket.onClose = (...args) => closes.push(args)
  ws.onclose?.({ code: 1006, reason: OKHTTP })
  ws.onclose?.({ code: 4003, reason: OKHTTP })
  ws.onclose?.({ code: 1006, reason: 'timeout' })
  assert.deepEqual(closes, [[1006, OKHTTP, 403], [4003, OKHTTP, undefined], [1006, 'timeout', undefined]])
})
