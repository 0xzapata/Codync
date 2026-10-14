import { StyleSheet, Text } from 'react-native'
import Animated from 'react-native-reanimated'
import { Motion, transition, useReducedMotion } from './motion'
import { PressScale } from './PressScale'
import { useColors } from './theme'

type Props = {
  value: boolean
  onValueChange: (value: boolean) => void
  /** The row's label, left of the switch. The whole row is the touch target. */
  label: string
  disabled?: boolean
}

const TRACK = { width: 34, height: 20 }
const PAD = 2

/** On/off switch: label on the left, a flat capsule track on the right. Not the stock Switch. */
export function Toggle({ value, onValueChange, label, disabled }: Props) {
  const colors = useColors()
  const reduced = useReducedMotion()
  const travel = TRACK.width - TRACK.height
  return (
    <PressScale
      onPress={() => onValueChange(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      style={[styles.row, { opacity: disabled ? 0.4 : 1 }]}
    >
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      <Animated.View style={[styles.track, { backgroundColor: value ? colors.accentFill : colors.bubbleUser }, transition(Motion.morph, reduced, 'backgroundColor')]}>
        {/* Black and white: the knob takes the opposite ink of an on track. */}
        <Animated.View
          style={[styles.thumb, { backgroundColor: value ? colors.onAccent : '#FFFFFF', transform: [{ translateX: value ? travel : 0 }] }, transition(Motion.morph, reduced, 'transform', 'backgroundColor')]}
        />
      </Animated.View>
    </PressScale>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 32 },
  label: { flex: 1, fontSize: 16 },
  track: { ...TRACK, borderRadius: TRACK.height / 2, justifyContent: 'center' },
  thumb: { width: TRACK.height - 2 * PAD, height: TRACK.height - 2 * PAD, borderRadius: TRACK.height / 2, marginLeft: PAD },
})
