import { StyleSheet, Text, View } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import type { BotStore } from '@core/bot-store'
import type { VersionMismatch } from '@core/compat'
import { updateNeededText } from '@core/update-needed-text'
import { Icon } from '../../ui/Icon'
import { Motion } from '../../ui/motion'
import { useColors } from '../../ui/theme'

/**
 * Says which side has to update before this app and a computer can work together (docs/reference/compatibility.md).
 * No update button yet: the app has no update path on Android, so the card spells out how to update the computer.
 */
export function UpdateNeededCard({ store, mismatch }: { store: BotStore; mismatch: VersionMismatch }) {
  const colors = useColors()
  const host = store.hostName
  return (
    <Animated.View
      entering={FadeIn.duration(Motion.fade.duration)}
      exiting={FadeOut.duration(Motion.fade.duration)}
      style={[styles.card, { backgroundColor: colors.bubbleAgent }]}
    >
      <Icon name="arrow.down.circle" size={22} color={colors.warning} />
      <View style={styles.text}>
        <Text style={[styles.title, { color: colors.text }]}>{updateNeededText.title(mismatch, host)}</Text>
        <Text style={[styles.detail, { color: colors.secondary }]}>
          {updateNeededText.detail(mismatch, host, store.hostVersion?.version, store.hello?.os)}
        </Text>
      </View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14, borderRadius: 16, marginTop: 12 },
  text: { flex: 1, gap: 6 },
  title: { fontSize: 15, fontWeight: '600' },
  detail: { fontSize: 13, lineHeight: 18 },
})
