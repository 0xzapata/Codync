import { View } from 'react-native'
import { ThinkingOrb } from './ThinkingOrb'

/** The loading indicator: the ThinkingOrb in its connecting state, never an ActivityIndicator. */
export function Spinner({ size = 14, color, label = 'Loading' }: { size?: number; color?: string; label?: string }) {
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} accessible>
      <ThinkingOrb state="connecting" size={size} color={color} />
    </View>
  )
}
