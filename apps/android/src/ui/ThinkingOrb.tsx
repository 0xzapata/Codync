import { memo, useEffect, useMemo } from 'react'
import { View } from 'react-native'
import { useFrameCallback, useSharedValue } from 'react-native-reanimated'
import { PathLayers, type PathLayer } from './PathLayers'
import { useReducedMotion } from './motion'
import { ORB_DOT_LEVELS, ORB_LINE_LEVELS, orbLineWidth, orbPaths, orbSpeed, type OrbState } from './thinking-orb-geometry'
import { levelOpacity } from './svg-path'
import { useColors } from './theme'

export type { OrbState }

/** The pose a still orb holds (and every orb starts from), as in the desktop ThinkingOrb. */
const REST_TIME = 0.6
/** The desktop draws the orb at 30 fps. */
const FRAME_MS = 1000 / 30

type Props = {
  state?: OrbState
  size?: number
  /** Defaults to the text color. */
  color?: string
  animated?: boolean
}

/**
 * Thinking-orbs states with their tuned dot geometry and depth shading (decorative: give it adjacent
 * text or an accessible outer label). A Reanimated frame callback writes the frame's path data on the UI
 * thread, so the orb keeps moving while JS is busy; it holds one still frame under Reduce Motion.
 */
export const ThinkingOrb = memo(function ThinkingOrb({ state = 'working', size = 16, color, animated = true }: Props) {
  const colors = useColors()
  const ink = color ?? colors.text
  const reduced = useReducedMotion()
  const running = animated && !reduced
  const rest = useMemo(() => orbPaths(state, size, REST_TIME), [state, size])
  const frame = useSharedValue<string[]>(rest)
  const lastDrawn = useSharedValue(-FRAME_MS)

  const loop = useFrameCallback((info) => {
    // The clock restarts at 0 when Reanimated re-registers the callback (a re-render), so a negative gap draws at once.
    const gap = info.timeSinceFirstFrame - lastDrawn.get()
    if (gap >= 0 && gap < FRAME_MS) return
    lastDrawn.set(info.timeSinceFirstFrame)
    frame.set(orbPaths(state, size, REST_TIME + (info.timeSinceFirstFrame / 1000) * orbSpeed(state, size)))
  }, false)

  useEffect(() => {
    frame.set(rest)
    loop.setActive(running)
    return () => loop.setActive(false)
  }, [rest, running, loop, frame])

  const layers = useMemo<PathLayer[]>(() => {
    const dots = Array.from({ length: ORB_DOT_LEVELS }, (_, k) => ({ color: ink, opacity: levelOpacity(k, ORB_DOT_LEVELS) }))
    const lines = Array.from({ length: ORB_LINE_LEVELS }, (_, k) => ({ color: ink, opacity: levelOpacity(k, ORB_LINE_LEVELS), strokeWidth: orbLineWidth(size) }))
    return [...lines, ...dots]
  }, [ink, size])

  return (
    <View style={{ width: size, height: size }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <PathLayers size={size} frame={frame} layers={layers} />
    </View>
  )
})
