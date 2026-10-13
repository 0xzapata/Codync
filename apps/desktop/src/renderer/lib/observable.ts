import { useCallback, useRef, useSyncExternalStore } from 'react'
import { Observable } from '../../../../shared/core/observable.ts'

/** Re-renders the component when `model` changes; returns it for convenience. */
export function useModel<T extends Observable | null | undefined>(model: T): T {
  useSyncExternalStore(
    model ? model.subscribe : noopSubscribe,
    model ? model.getVersion : zero,
  )
  return model
}

const noopSubscribe = () => () => {}
const zero = () => 0

/** Re-renders on a change to any of `models` (a list whose length may change). */
export function useModels(models: Observable[]) {
  const key = useRef<{ models: Observable[]; version: number }>({ models, version: 0 })
  key.current.models = models
  useSyncExternalStore(
    useCallback((cb: () => void) => {
      const offs = key.current.models.map((m) => m.subscribe(() => {
        key.current.version++
        cb()
      }))
      return () => offs.forEach((off) => off())
    }, [models.length, ...models]),
    () => key.current.version,
  )
}
