import { StyleSheet, View } from 'react-native'
import { useColors } from './theme'

/** A one-pixel separator line in the border color. */
export function Hairline() {
  const colors = useColors()
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }} />
}
