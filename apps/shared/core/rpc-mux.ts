// The inner RPC (spec §6.5) over whichever channel is up: `{"id","m","b"}` calls and `{"id","sub","b"}` streams, matched to
// `ok` / `err` / `ev` / `end`. Ids count up for the life of the mux, so none is ever reused. The host answers a 33rd call
// in flight (or a 5th stream) with 429, so more than that wait here instead.

import { HostError } from './host-client.ts'

/** Host limits (channel.rs MAX_REQUESTS, MAX_SUBS). */
export const MAX_CALLS = 32
export const MAX_SUBS = 4
const PROBE_TIMEOUT_MS = 20_000

interface Call {
  id: number
  method: string
  body: unknown
  timer: ReturnType<typeof setTimeout> | undefined
  resolve(value: unknown): void
  reject(error: unknown): void
}

interface Sub {
  id: number
  kind: string
  body: unknown
  onData(line: string): void
  onEnd(error: HostError | null): void
}

/** A consumer's callback must not break the receive loop. */
function guarded(run: () => void) {
  try {
    run()
  } catch (error) {
    console.error('channel consumer threw', error)
  }
}

export class RpcMux {
  /** Null while no channel is up: everything waits in the queues. */
  private send: ((message: string) => void) | null = null
  private nextId = 0
  private readonly calls = new Map<number, Call>()
  private readonly subs = new Map<number, Sub>()
  private callQueue: Call[] = []
  private subQueue: Sub[] = []

  /** A channel is up: send what waits. */
  attach(send: (message: string) => void) {
    this.send = send
    this.pump()
  }

  /** The channel is gone: what was in flight fails with `error` (a stream's owner resubscribes from its own rev); the queues wait. */
  detach(error: HostError) {
    this.send = null
    const calls = [...this.calls.values()]
    const subs = [...this.subs.values()]
    this.calls.clear()
    this.subs.clear()
    for (const call of calls) this.settle(call, 'reject', error)
    for (const sub of subs) guarded(() => sub.onEnd(error))
  }

  /** Nothing will be sent soon (offline, stopped): the queues fail too. */
  failQueued(error: HostError) {
    const calls = this.callQueue
    const subs = this.subQueue
    this.callQueue = []
    this.subQueue = []
    for (const call of calls) this.settle(call, 'reject', error)
    for (const sub of subs) guarded(() => sub.onEnd(error))
  }

  /** `timeoutMs` covers the wait for a channel and a free slot as well as the host's answer. */
  call(method: string, body: unknown, timeoutMs: number): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const call: Call = { id: 0, method, body, timer: undefined, resolve, reject }
      call.timer = setTimeout(() => this.expire(call), timeoutMs)
      this.callQueue.push(call)
      this.pump()
    })
  }

  /** Returns the cancel function. Cancelling never calls `onEnd`. */
  stream(kind: string, body: unknown, onData: (line: string) => void, onEnd: (error: HostError | null) => void): () => void {
    const sub: Sub = { id: 0, kind, body, onData, onEnd }
    this.subQueue.push(sub)
    this.pump()
    return () => this.cancel(sub)
  }

  /**
   * A cheap read-only call whose answer nobody awaits: proof of life for a direct channel. The WHATWG WebSocket API shows
   * no ping or pong frames, so the host's 15 s pings can't be seen from JS. It takes a slot like any call: the host counts it.
   */
  probe() {
    if (this.send) this.call('usage', null, PROBE_TIMEOUT_MS).catch(() => {})
  }

  /** One decrypted message from the host. */
  handle(message: string) {
    let obj: Record<string, unknown>
    try {
      const parsed: unknown = JSON.parse(message)
      if (typeof parsed !== 'object' || parsed === null) return
      obj = parsed as Record<string, unknown>
    } catch {
      return
    }
    const id = obj.id
    if (typeof id !== 'number') return
    if ('ev' in obj) {
      const sub = this.subs.get(id)
      if (sub && obj.ev !== null) guarded(() => sub.onData(JSON.stringify(obj.ev)))
    } else if (obj.end === true) {
      const sub = this.subs.get(id)
      if (!sub) return
      this.subs.delete(id)
      guarded(() => sub.onEnd(null))
      this.pump()
    } else if ('err' in obj) {
      const err = (obj.err ?? {}) as { status?: unknown; message?: unknown }
      const status = typeof err.status === 'number' ? err.status : 500
      const error = new HostError(status, typeof err.message === 'string' ? err.message : `Host error ${status}`)
      const call = this.calls.get(id)
      const sub = this.subs.get(id)
      if (call) {
        this.calls.delete(id)
        this.settle(call, 'reject', error)
      } else if (sub) {
        this.subs.delete(id)
        guarded(() => sub.onEnd(error))
      }
      this.pump()
    } else if ('ok' in obj) {
      const call = this.calls.get(id)
      if (!call) return
      this.calls.delete(id)
      this.settle(call, 'resolve', obj.ok)
      this.pump()
    }
  }

  private pump() {
    const send = this.send
    if (!send) return
    while (this.callQueue.length && this.calls.size < MAX_CALLS) {
      const call = this.callQueue.shift()!
      call.id = ++this.nextId
      this.calls.set(call.id, call)
      try {
        send(JSON.stringify({ id: call.id, m: call.method, b: call.body ?? null }))
      } catch (error) {
        this.calls.delete(call.id)
        this.settle(call, 'reject', error instanceof HostError ? error : HostError.unreachable())
      }
    }
    while (this.subQueue.length && this.subs.size < MAX_SUBS) {
      const sub = this.subQueue.shift()!
      sub.id = ++this.nextId
      this.subs.set(sub.id, sub)
      try {
        send(JSON.stringify({ id: sub.id, sub: sub.kind, b: sub.body }))
      } catch (error) {
        this.subs.delete(sub.id)
        guarded(() => sub.onEnd(error instanceof HostError ? error : HostError.unreachable()))
      }
    }
  }

  private settle(call: Call, how: 'resolve' | 'reject', value: unknown) {
    clearTimeout(call.timer)
    call[how](value)
  }

  /** Timed out: the host drops the answer of a cancelled call (one already started still runs). */
  private expire(call: Call) {
    const queued = this.callQueue.indexOf(call)
    if (queued >= 0) {
      this.callQueue.splice(queued, 1)
    } else if (this.calls.get(call.id) === call) {
      this.calls.delete(call.id)
      this.sendCancel(call.id)
    }
    call.reject(HostError.unreachable())
    this.pump()
  }

  private cancel(sub: Sub) {
    const queued = this.subQueue.indexOf(sub)
    if (queued >= 0) {
      this.subQueue.splice(queued, 1)
    } else if (this.subs.get(sub.id) === sub) {
      this.subs.delete(sub.id)
      this.sendCancel(sub.id)
      this.pump()
    }
  }

  private sendCancel(id: number) {
    try {
      this.send?.(JSON.stringify({ id, cancel: true }))
    } catch {}
  }
}
