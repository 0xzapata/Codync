/** A model object views follow: `changed()` re-renders every view that uses it. */
export class Observable {
  #listeners = new Set<() => void>()
  #version = 0
  #scheduled = false

  /** Coalesced to one notification per microtask, like SwiftUI's batched updates. */
  protected changed() {
    if (this.#scheduled) return
    this.#scheduled = true
    queueMicrotask(() => {
      this.#scheduled = false
      this.#version++
      for (const listener of [...this.#listeners]) listener()
    })
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => void this.#listeners.delete(listener)
  }

  getVersion = () => this.#version
}
