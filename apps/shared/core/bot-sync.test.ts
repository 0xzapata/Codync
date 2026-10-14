// BotSync on a plain transport (no linkState), which is what the desktop's loopback transport is: the events loop is unchanged.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BotStore } from './bot-store.ts'
import type { ClientEnv } from './client-env.ts'
import { HostError, type HostTransport } from './host-client.ts'
import type { Computer } from './models.ts'
import { pause, until } from './fake-host.ts'

const computer: Computer = { id: 'c1', name: 'Mac', signKey: 'k', urls: [] }
const env = (client: ClientEnv['client']): ClientEnv => ({ appVersion: '2.16.0', client, minHost: '2.12.0', storage: { getItem: () => null, setItem: () => {} }, files: null as never })

function plain(end: (n: number) => HostError | null) {
  const log = { hellos: 0, streams: [] as string[] }
  const transport: HostTransport = {
    call: async () => (log.hellos++, { name: 'Mac', version: '2.16.0', hostId: 'h' }),
    stream(path, onData, onEnd) {
      log.streams.push(path)
      const n = log.streams.length
      queueMicrotask(() => {
        const error = end(n)
        if (error) return onEnd(error)
        onData(JSON.stringify({ type: 'hello', hostId: 'h', rev: 0, usage: { providers: [] }, screen: null }))
      })
      return () => {}
    },
  }
  return { transport, log }
}

test('the events stream names the client the environment gives, and a live stream goes online', async () => {
  for (const client of ['desktop', 'android'] as const) {
    const { transport, log } = plain(() => null)
    const store = new BotStore(computer, true, () => transport, env(client))
    store.start()
    await until(() => store.connection.kind === 'online', 'online')
    assert.equal(log.streams[0], `/events?since=0&client=${client}`)
    store.retire()
  }
})

test('a dropped stream is retried after the backoff, and a 401 is not retried', async () => {
  const flaky = plain((n) => (n === 1 ? new HostError(0, 'reset') : null))
  const a = new BotStore(computer, true, () => flaky.transport, env('desktop'))
  a.start()
  await until(() => flaky.log.streams.length === 2 && a.connection.kind === 'online', 'the retry', 3000)

  const revoked = plain(() => new HostError(401, 'no'))
  const b = new BotStore(computer, true, () => revoked.transport, env('desktop'))
  b.start()
  await until(() => b.connection.kind === 'offline', 'the held failure shows after the 1 s grace', 3000)
  assert.deepEqual(b.connection, { kind: 'offline', message: 'no' })
  await pause(1300)
  assert.equal(revoked.log.streams.length, 1, 'no retry after a 401')
  a.retire()
  b.retire()
})
