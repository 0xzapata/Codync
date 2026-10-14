import { StyleSheet } from 'react-native'
import { Icon } from './Icon'
import type { IconName } from './icons'
import { PressScale } from './PressScale'
import { alpha, useColors } from './theme'

type Props = {
  icon: IconName
  /** Required: an icon-only button has no other name for TalkBack. */
  accessibilityLabel: string
  onPress: () => void
  disabled?: boolean
  haptic?: boolean
  size?: number
  color?: string
}

const BOX = 36

/** Icon-only button: a 36 dp box that fills with the text color at 14% while pressed, 48 dp to touch. */
export function IconButton({ icon, accessibilityLabel, onPress, disabled, haptic, size = BOX, color }: Props) {
  const colors = useColors()
  return (
    <PressScale
      onPress={onPress}
      disabled={disabled}
      haptic={haptic}
      accessibilityLabel={accessibilityLabel}
      hitSlop={Math.max(0, (48 - size) / 2)}
      style={[styles.box, { width: size, height: size, borderRadius: size * 0.28, backgroundColor: alpha(colors.text, 0), opacity: disabled ? 0.35 : 1 }]}
      pressedStyle={{ backgroundColor: alpha(colors.text, 0.14) }}
    >
      <Icon name={icon} size={size / 2} color={color ?? colors.secondary} />
    </PressScale>
  )
}

const styles = StyleSheet.create({ box: { alignItems: 'center', justifyContent: 'center' } })
