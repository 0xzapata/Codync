import { SymbolView } from 'expo-symbols'
import { Text } from 'react-native'
import { ICONS, type IconName } from './icons'
import { useColors } from './theme'

type Props = { name: IconName; size?: number; color?: string }

/** A Material Symbol drawn from an SF Symbol name; a name the table lacks draws "?" instead of crashing. */
export function Icon({ name, size = 20, color }: Props) {
  const colors = useColors()
  const tint = color ?? colors.secondary
  const entry = (ICONS as Record<string, (typeof ICONS)[IconName] | undefined>)[name]
  if (!entry) return <Text style={{ width: size, height: size, fontSize: size * 0.8, textAlign: 'center', color: tint }}>?</Text>
  return <SymbolView name={{ android: entry.material }} size={size} tintColor={tint} />
}
