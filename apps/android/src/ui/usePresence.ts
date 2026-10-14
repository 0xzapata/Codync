import { useEffect, useState } from 'react'
import { useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { Motion, useReducedMotion } from './motion'

// Plain numbers only: a worklet closure must not capture the whole `Motion` table (its CSS easings are class instances).
const LAYOUT = Motion.layout
const FADE = { duration: Motion.fade.duration, easing: Motion.fade.easing }

/**
 * Mounts an overlay while it is visible or animating out. `open` runs 0 to 1 with the layout spring
 * (a fade under Reduce Motion) and back to 0 on close; `mounted` turns false once it is back at 0.
 * `exitVelocity` (open units per second) hands a drag's speed to the exit spring.
 */
export function usePresence(visible: boolean, exitVelocity?: SharedValue<number>) {
  const reduced = useReducedMotion()
  const [mounted, setMounted] = useState(visible)
  const open = useSharedValue(0)

  useEffect(() => {
    const unmount = (finished?: boolean) => {
      'worklet'
      if (finished) scheduleOnRN(setMounted, false)
    }
    if (visible) {
      setMounted(true)
      open.set(reduced ? withTiming(1, FADE) : withSpring(1, LAYOUT))
    } else {
      open.set(reduced ? withTiming(0, FADE, unmount) : withSpring(0, { ...LAYOUT, velocity: exitVelocity?.get() ?? 0 }, unmount))
    }
  }, [visible, reduced, open, exitVelocity])

  return { mounted, open, reduced }
}
