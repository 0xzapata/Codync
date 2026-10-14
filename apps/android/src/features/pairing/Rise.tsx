import type { ReactNode } from 'react'
import type { StyleProp, ViewStyle } from 'react-native'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import { usePresence } from '../../ui/usePresence'

/** Fades up into place once `shown` (the welcome's entrance beats, `rise` in WelcomeView.swift); Reduce Motion only fades. */
export function Rise({ shown, children, style }: { shown: boolean; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { open, reduced } = usePresence(shown)
  const animated = useAnimatedStyle(() => ({ opacity: open.get(), transform: [{ translateY: reduced ? 0 : (1 - open.get()) * 14 }] }))
  return <Animated.View style={[style, animated]}>{children}</Animated.View>
}
