import { StyleSheet, Text, View } from 'react-native'
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated'
import type { BotStore } from '@core/bot-store'
import { Icon } from '../../ui/Icon'
import { IconButton } from '../../ui/IconButton'
import { Motion } from '../../ui/motion'
import { avatarColor, useColors } from '../../ui/theme'
import { computerIcon, computerStatusText, isOffline, routeIcon } from './status'
import { UpdateNeededCard } from './UpdateNeededCard'

/** A computer this phone can use: its icon in its color, name, connection, how it is reached, and Forget. */
export function ComputerRow({ store, stale, onForget }: { store: BotStore; stale: boolean; onForget: () => void }) {
  const colors = useColors()
  const connection = store.shownConnection
  const mismatch = store.mismatch
  const status = computerStatusText(connection, mismatch, stale)
  const route = connection.kind === 'online' ? routeIcon(store.hostRoute) : null
  const { color, device } = store.computer

  return (
    <Animated.View layout={LinearTransition.duration(Motion.layout.duration)}>
      <View style={styles.row}>
        <View style={styles.badge} accessibilityElementsHidden importantForAccessibility="no">
          <Icon name={computerIcon(device, store.hello?.os)} size={26} color={color ? avatarColor(color) : colors.text} />
        </View>
        <View style={styles.text}>
          <Text numberOfLines={1} style={[styles.name, { color: colors.text }]}>{store.hostName}</Text>
          <View style={styles.statusLine}>
            {/* A new status fades in over the old one: Connecting… to Online is a change worth seeing. */}
            <Animated.Text
              key={status}
              entering={FadeIn.duration(Motion.fade.duration)}
              numberOfLines={stale ? 2 : 1}
              accessibilityLiveRegion="polite"
              style={[styles.status, { color: isOffline(connection) ? colors.attention : colors.secondary }]}
            >
              {status}
            </Animated.Text>
            {route ? (
              <View accessible accessibilityLabel={route.label}>
                <Icon name={route.icon} size={14} color={colors.secondary} />
              </View>
            ) : null}
          </View>
        </View>
        <IconButton icon="trash" accessibilityLabel={`Remove ${store.hostName}`} onPress={onForget} />
      </View>
      {mismatch ? <UpdateNeededCard store={store} mismatch={mismatch} /> : null}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  badge: { width: 40, alignItems: 'center' },
  text: { flex: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: '600' },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  status: { flexShrink: 1, fontSize: 14 },
})
