// A WebSocket as the channel sees it. Injected, never a global: React Native's takes headers as a third argument,
// Node's global one ignores them (relay tests there use a fake).

export interface ChannelSocket {
  /** Set by the owner right after the factory returns; each fires from a later task, never during the factory call. */
  onMessage: ((text: string) => void) | null
  /** Fires once, for every end: a peer close frame, a failed connect (1006) or our own `close`. `httpStatus`: the upgrade was refused with it. */
  onClose: ((code: number, reason: string, httpStatus?: number) => void) | null
  /** Sends are held until the socket opens, so a caller may send its first message at once. */
  send(text: string): void
  /** Starts a close; never throws. */
  close(code: number): void
}

export type SocketFactory = (url: string, headers?: Record<string, string>) => ChannelSocket

/** The part of a WHATWG WebSocket the adapter uses. */
export interface WebSocketLike {
  onopen: (() => void) | null
  onmessage: ((event: { data: unknown }) => void) | null
  onclose: ((event: { code: number; reason: string }) => void) | null
  onerror: ((event: unknown) => void) | null
  send(text: string): void
  close(code?: number): void
}

export type WebSocketCtor = new (url: string, protocols?: string | string[], options?: { headers?: Record<string, string> }) => WebSocketLike

/** OkHttp's message for a refused upgrade, which React Native hands over as the reason of a 1006 close. Node and browsers give no status. */
export function refusedStatus(reason: string): number | undefined {
  const status = /Expected HTTP 101 response but was '(\d{3})/.exec(reason)?.[1]
  return status ? Number(status) : undefined
}

/** `new WebSocket(url)`, or `new WebSocket(url, undefined, { headers })` when headers are needed (React Native). */
export function webSocketFactory(Ctor: WebSocketCtor): SocketFactory {
  return (url, headers) => {
    const ws = headers ? new Ctor(url, undefined, { headers }) : new Ctor(url)
    let held: string[] | null = []
    const socket: ChannelSocket = {
      onMessage: null,
      onClose: null,
      send: (text) => (held ? held.push(text) : ws.send(text)),
      // The browser API refuses codes outside 1000 and 3000-4999 (1011 included): the peer sees 1000 instead.
      close: (code) => {
        try {
          ws.close(code === 1000 || (code >= 3000 && code <= 4999) ? code : 1000)
        } catch {}
      },
    }
    ws.onopen = () => {
      const queued = held ?? []
      held = null
      for (const text of queued) ws.send(text)
    }
    ws.onmessage = (event) => {
      if (typeof event.data === 'string') socket.onMessage?.(event.data)
    }
    // Only a failed connect (1006) can mean a refusal: a peer's own close frame may say anything.
    ws.onclose = (event) => socket.onClose?.(event.code, event.reason, event.code === 1006 ? refusedStatus(event.reason) : undefined)
    ws.onerror = () => {} // a close always follows
    return socket
  }
}
