import assert from 'node:assert/strict'
import { test } from 'node:test'
import { directChannelUrl, isCloudUrl, isDirectUrl, parseWebUrl, relayDeviceRequest, streamRequest } from './channel-url.ts'

test('direct URLs become channel URLs', () => {
  assert.equal(directChannelUrl('http://10.0.0.5:19222'), 'ws://10.0.0.5:19222/channel?v=1')
  assert.equal(directChannelUrl('https://Mac.Tail.ts.net'), 'wss://mac.tail.ts.net/channel?v=1')
  assert.equal(directChannelUrl('http://[fd7a::1]:19222/'), 'ws://[fd7a::1]:19222/channel?v=1')
  assert.equal(directChannelUrl('ftp://x'), null)
  assert.equal(directChannelUrl('http://user@host'), null)
  assert.equal(directChannelUrl('http://host:99999'), null)
})

test('what counts as a direct or cloud address', () => {
  assert.ok(isDirectUrl('http://10.0.0.5:19222'))
  assert.ok(!isDirectUrl('10.0.0.5:19222'))
  assert.ok(isCloudUrl('https://api.codync.dev'))
  assert.ok(!isCloudUrl('http://api.codync.dev'))
  assert.equal(parseWebUrl('https://x.dev/base/')?.path, '/base')
})

test('the relay request signs the authority and path the socket sends', () => {
  const id = 'A'.repeat(22)
  assert.deepEqual(relayDeviceRequest('https://api.codync.dev', id), {
    url: `wss://api.codync.dev/v1/relay/device/${id}?v=1`,
    authority: 'api.codync.dev',
    pathAndQuery: `/v1/relay/device/${id}?v=1`,
  })
  const paired = relayDeviceRequest('https://API.example.com:8443/prefix/', id, 'offer_1')
  assert.equal(paired?.url, `wss://api.example.com:8443/prefix/v1/relay/device/${id}?v=1&pair=offer_1`)
  assert.equal(paired?.authority, 'api.example.com:8443')
  assert.equal(relayDeviceRequest('https://x.dev:443', id)?.authority, 'x.dev')
  assert.equal(relayDeviceRequest('http://x.dev', id), null)
})

test('stream paths become subscriptions', () => {
  assert.deepEqual(streamRequest('/events?since=12&client=android'), { sub: 'events', body: { since: 12, client: 'android' } })
  assert.deepEqual(streamRequest('/events?since=0&client=a%20b'), { sub: 'events', body: { since: 0, client: 'a b' } })
  assert.deepEqual(streamRequest('/term/abc%2F1'), { sub: 'term', body: { term: 'abc/1' } })
  assert.equal(streamRequest('/other'), null)
})
