import { StyleSheet, Text } from 'react-native'
import { PressScale } from './PressScale'
import { useColors } from './theme'

type Props = {
  label: string
  onPress: () => void
  kind?: 'primary' | 'secondary' | 'destructive'
  disabled?: boolean
  haptic?: boolean
}

/** The filled call to action: a capsule, no border. Primary is the accent ink, secondary the grey bubble, destructive the danger red. */
export function Button({ label, onPress, kind = 'primary', disabled, haptic }: Props) {
  const colors = useColors()
  const fill = kind === 'primary' ? colors.accentFill : kind === 'destructive' ? colors.danger : colors.bubbleUser
  // Destructive text is onAccent (white on the light red, black on the dark mode pink) so it stays readable in both schemes.
  const ink = kind === 'secondary' ? colors.text : colors.onAccent
  return (
    <PressScale
      onPress={onPress}
      disabled={disabled}
      haptic={haptic}
      accessibilityLabel={label}
      hitSlop={2}
      style={[styles.capsule, { backgroundColor: fill, opacity: disabled ? 0.4 : 1 }]}
      pressedStyle={{ opacity: 0.85 }}
    >
      <Text style={[styles.label, { color: ink }]}>{label}</Text>
    </PressScale>
  )
}

const styles = StyleSheet.create({
  capsule: { borderRadius: 999, paddingHorizontal: 18, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  label: { fontSize: 16, fontWeight: '500' },
})
