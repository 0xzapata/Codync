import { useState } from 'react'
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { Motion, useReducedMotion } from '../../ui/motion'
import { useColors } from '../../ui/theme'

const MORPH = { duration: Motion.morph.duration, easing: Motion.morph.easing }
const PAD = 3

/** Codync's own segmented choice (never a stock Picker): a capsule track and a thumb that slides to the chosen option. */
export function SegmentedChoice<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string }[]; onChange: (id: T) => void }) {
  const colors = useColors()
  const reduced = useReducedMotion()
  const [width, setWidth] = useState(0)
  const index = Math.max(0, options.findIndex((o) => o.id === value))
  const slot = Math.max(0, (width - PAD * 2) / options.length)
  const x = useSharedValue(index * slot)

  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }))
  const place = (next: number, instant: boolean) => x.set(instant || reduced ? next : withTiming(next, MORPH))

  return (
    <View
      onLayout={(e: LayoutChangeEvent) => {
        setWidth(e.nativeEvent.layout.width)
        x.set(index * Math.max(0, (e.nativeEvent.layout.width - PAD * 2) / options.length))
      }}
      style={[styles.track, { backgroundColor: colors.bubbleUser }]}
      accessibilityRole="radiogroup"
    >
      <Animated.View style={[styles.thumb, { width: slot, backgroundColor: colors.background }, thumb]} />
      {options.map((option, i) => (
        <Pressable
          key={option.id}
          style={styles.option}
          accessibilityRole="radio"
          accessibilityState={{ selected: option.id === value }}
          onPress={() => {
            place(i * slot, false)
            onChange(option.id)
          }}
        >
          <Text style={[styles.label, { color: option.id === value ? colors.text : colors.secondary }]}>{option.label}</Text>
        </Pressable>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: 999, padding: PAD },
  thumb: { position: 'absolute', top: PAD, bottom: PAD, left: PAD, borderRadius: 999 },
  option: { flex: 1, alignItems: 'center', paddingVertical: 8, minHeight: 44, justifyContent: 'center' },
  label: { fontSize: 15, fontWeight: '500' },
})
