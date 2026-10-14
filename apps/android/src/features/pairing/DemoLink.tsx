import { Linking, StyleSheet, Text } from 'react-native'
import { Icon } from '../../ui/Icon'
import { PressScale } from '../../ui/PressScale'
import { useColors } from '../../ui/theme'

/** Opens a short recording of the app in use on YouTube, for anyone who cannot pair a computer yet. */
export function DemoLink() {
  const colors = useColors()
  return (
    <PressScale
      accessibilityRole="link"
      accessibilityLabel="Watch the demo"
      onPress={() => Linking.openURL('https://youtube.com/shorts/xtZ5WeyOewU').catch(() => undefined)}
      style={styles.row}
    >
      <Icon name="play.circle.fill" size={20} color={colors.text} />
      <Text style={[styles.label, { color: colors.text }]}>Watch the demo</Text>
    </PressScale>
  )
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4, alignSelf: 'flex-start' }, label: { fontSize: 15, fontWeight: '500' } })
