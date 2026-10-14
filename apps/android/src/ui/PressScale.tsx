import * as Haptics from 'expo-haptics'
import { useState, type ReactNode } from 'react'
import { Pressable, type AccessibilityRole, type AccessibilityState, type StyleProp, type ViewStyle } from 'react-native'
import Animated from 'react-native-reanimated'
import { Motion, transition, useReducedMotion } from './motion'

type Props = {
  onPress?: () => void
  disabled?: boolean
  /** A light tap on commit. */
  haptic?: boolean
  accessibilityLabel?: string
  accessibilityRole?: AccessibilityRole
  /** Merged with `disabled`, e.g. `{ checked }` for a switch. */
  accessibilityState?: AccessibilityState
  /** Extra touch area around the visible box, in dp. */
  hitSlop?: number
  style?: StyleProp<ViewStyle>
  /** Merged over `style` while the finger is down. */
  pressedStyle?: ViewStyle
  children: ReactNode
}

/** The press of every Codync control: shrink to 98% in 50 ms. The Android ripple is off, the scale replaces it. */
export function PressScale({ onPress, disabled, haptic, accessibilityLabel, accessibilityRole = 'button', accessibilityState, hitSlop, style, pressedStyle, children }: Props) {
  const reduced = useReducedMotion()
  const [pressed, setPressed] = useState(false)
  const down = pressed && !disabled
  const commit = () => {
    // Best effort: a phone without a vibrator must not break the tap.
    if (haptic) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined)
    onPress?.()
  }
  return (
    <Pressable
      onPress={commit}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ ...accessibilityState, disabled: !!disabled }}
    >
      <Animated.View
        style={[style, down && pressedStyle, { transform: [{ scale: down ? Motion.pressScale : 1 }] }, transition(Motion.press, reduced, 'transform', 'opacity', 'backgroundColor')]}
      >
        {children}
      </Animated.View>
    </Pressable>
  )
}
