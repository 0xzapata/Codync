import { memo, useEffect, useMemo } from 'react'
import { View } from 'react-native'
import { useFrameCallback, useSharedValue } from 'react-native-reanimated'
import { AVATAR_INK_LEVELS, AVATAR_TINT_LEVELS, avatarDots, avatarPaths } from './avatar-geometry'
import { PathLayers, type PathLayer } from './PathLayers'
import { useReducedMotion } from './motion'
import { levelOpacity } from './svg-path'
import { avatarColor, useColors, type AvatarMood } from './theme'

type Props = {
  /** One of `AVATAR_SHAPES`; an unknown name draws the blob. */
  shape: string
  /** An avatar swatch id, or a hex color with `tint`. */
  color: string
  tint?: string
  size?: number
  mood?: AvatarMood
}

/**
 * Grok-Bot-style character drawn like the app icon: an even grid of dots shaded as if the silhouette
 * were a ball, with hollow eyes that glance while it works and blink now and then. Idle (or Reduce
 * Motion) draws one frame; working and needsInput run a Reanimated frame callback on the UI thread.
 */
export const CharacterAvatar = memo(function CharacterAvatar({ shape, color, tint, size = 40, mood = 'idle' }: Props) {
  const colors = useColors()
  const fill = tint ?? avatarColor(color)
  const reduced = useReducedMotion()
  const running = mood !== 'idle' && !reduced
  const dots = useMemo(() => avatarDots(shape, size), [shape, size])
  const rest = useMemo(() => avatarPaths(dots, size, mood, 0, true), [dots, size, mood])
  const frame = useSharedValue<string[]>(rest)

  const loop = useFrameCallback((info) => {
    frame.set(avatarPaths(dots, size, mood, (info.timeSinceFirstFrame / 1000) % 3600, false))
  }, false)

  useEffect(() => {
    frame.set(rest)
    loop.setActive(running)
    return () => loop.setActive(false)
  }, [rest, running, loop, frame])

  const layers = useMemo<PathLayer[]>(
    () => [
      ...Array.from({ length: AVATAR_INK_LEVELS }, (_, k) => ({ color: colors.text, opacity: levelOpacity(k, AVATAR_INK_LEVELS) })),
      ...Array.from({ length: AVATAR_TINT_LEVELS }, (_, k) => ({ color: fill, opacity: levelOpacity(k, AVATAR_TINT_LEVELS) })),
    ],
    [colors.text, fill],
  )

  return (
    <View style={{ width: size, height: size }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <PathLayers size={size} frame={frame} layers={layers} />
    </View>
  )
})
