// Reconnect delays (§7.6): from 1 s doubling to 30 s, full jitter, back to 1 s after a connection stayed up for a minute.

const STABLE_MS = 60_000
const CAP_S = 30

export class Backoff {
  private attempt = 0
  private readonly random: () => number

  constructor(random: () => number = Math.random) {
    this.random = random
  }

  /** The next delay in ms; `ranMs` is how long the connection that just ended had been up. */
  next(ranMs = 0): number {
    if (ranMs > STABLE_MS) this.attempt = 0
    const cap = Math.min(CAP_S, 2 ** this.attempt)
    this.attempt += 1
    return Math.floor(this.random() * cap * 1000)
  }

  reset() {
    this.attempt = 0
  }
}
