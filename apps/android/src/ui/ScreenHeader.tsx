import { StyleSheet, Text, View } from 'react-native'
import type { ReactNode } from 'react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { IconButton } from './IconButton'
import { useColors } from './theme'

type Props = {
  title: string
  /** Shows the leading back button. */
  onBack?: () => void
  trailing?: ReactNode
}

const SIDE = 64 // wide enough for one 36 dp button plus its padding, so the title stays centered

/** A full screen's top bar (replaces the navigation bar): optional back button, centered title, trailing slot. */
export function ScreenHeader({ title, onBack, trailing }: Props) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  return (
    <View style={[styles.bar, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={styles.row}>
        <Text numberOfLines={1} accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{title}</Text>
        {onBack ? <IconButton icon="chevron.left" accessibilityLabel="Back" onPress={onBack} /> : null}
        <View style={styles.spacer} />
        {trailing}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  bar: { paddingHorizontal: 12 },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { position: 'absolute', left: SIDE, right: SIDE, textAlign: 'center', fontSize: 17, fontWeight: '600' },
  spacer: { flex: 1 },
})
