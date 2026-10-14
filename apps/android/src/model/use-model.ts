import { useMemo, useRef, useSyncExternalStore } from 'react'
import type { Observable } from '@core/observable'

// Same two hooks as apps/desktop/src/renderer/lib/observable.ts (the desktop copy is not importable from here).

const noopSubscribe = () => () => {}
const zero = () => 0

/** Re-renders the component when `model` changes; returns it for convenience. */
export function useModel<T extends Observable | null | undefined>(model: T): T {
  useSyncExternalStore(model ? model.subscribe : noopSubscribe, model ? model.getVersion : zero)
  return model
}

let nextId = 0
const ids = new WeakMap<object, number>()
const identity = (model: object) => ids.get(model) ?? (ids.set(model, ++nextId), nextId)

/** Re-renders on a change to any of `models` (a list whose members may change, e.g. one store per computer). */
export function useModels(models: Observable[]) {
  const members = models.map(identity).join()
  const subscribe = useMemo(
    () => (notify: () => void) => {
      const offs = models.map((m) => m.subscribe(notify))
      return () => offs.forEach((off) => off())
    },
    // `members` stands for the list: a replaced or added model resubscribes, a re-render with the same ones does not.
    [members],
  )
  // Versions only grow, so their sum changes whenever any one model changes.
  useSyncExternalStore(subscribe, () => models.reduce((sum, m) => sum + m.getVersion(), 0))
}

/** The last non-null `value`, so a dialog keeps its words while it animates out. */
export function useRetained<T>(value: T | null): T | null {
  const last = useRef(value)
  if (value !== null) last.current = value
  return last.current
}
