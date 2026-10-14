import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import { Button } from './Button'
import { useColors } from './theme'
import { usePresence } from './usePresence'

export type DialogAction = { title: string; destructive?: boolean; onPress: () => void }

type Props = {
  visible: boolean
  onClose: () => void
  title: string
  message?: string
  actions: DialogAction[]
  /** The Cancel button's label; `null` leaves no cancel (then the dim area and Back do nothing). */
  cancel?: string | null
}

const SCRIM = 0.35

/**
 * A centered card over a dimmed screen with the actions and Cancel: the Android `.codyncDialog`, in
 * place of `Alert.alert`. Back is Cancel. It fades and grows from 95%; under Reduce Motion it only fades.
 */
export function Dialog({ visible, onClose, title, message, actions, cancel = 'Cancel' }: Props) {
  const colors = useColors()
  const { mounted, open, reduced } = usePresence(visible)
  const cancelable = cancel !== null
  const dismiss = cancelable ? onClose : undefined

  const scrimStyle = useAnimatedStyle(() => ({ opacity: SCRIM * open.get() }))
  const cardStyle = useAnimatedStyle(() => ({
    opacity: open.get(),
    transform: [{ scale: reduced ? 1 : 0.95 + 0.05 * open.get() }],
  }))

  if (!mounted) return null
  return (
    <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={dismiss}>
      <View style={styles.fill}>
        <Animated.View style={[styles.fill, styles.scrim, scrimStyle]} />
        <Pressable style={styles.fill} onPress={dismiss} importantForAccessibility="no" accessibilityElementsHidden />
        <View style={styles.center} pointerEvents="box-none">
          <Animated.View style={[styles.card, { backgroundColor: colors.bubbleAgent }, cardStyle]} role="alertdialog" accessibilityViewIsModal>
            <View style={styles.text}>
              <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">{title}</Text>
              {message ? <Text style={[styles.message, { color: colors.secondary }]}>{message}</Text> : null}
            </View>
            <View style={styles.actions}>
              {actions.map((action) => (
                <Button
                  key={action.title}
                  label={action.title}
                  kind={action.destructive ? 'destructive' : 'primary'}
                  onPress={() => {
                    onClose()
                    action.onPress()
                  }}
                />
              ))}
              {cancelable ? <Button label={cancel} kind="secondary" onPress={onClose} /> : null}
            </View>
          </Animated.View>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill },
  scrim: { backgroundColor: '#000000' },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 320, borderRadius: 22, padding: 18, gap: 14 },
  text: { gap: 6, alignItems: 'center' },
  title: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
  message: { fontSize: 15, textAlign: 'center' },
  actions: { gap: 8, alignSelf: 'stretch' },
})
