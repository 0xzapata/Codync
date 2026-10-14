import { useEffect, type ReactNode } from 'react'
import { Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler'
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'
import { DismissModal } from './modal-context'
import { Motion } from './motion'
import { alpha, useColors } from './theme'
import { usePresence } from './usePresence'

type Props = {
  visible: boolean
  onClose: () => void
  /** Title the content with `ModalHeader`; it closes through the context this sheet provides. */
  children: ReactNode
}

const SCRIM = 0.35
const FLICK = 800 // dp/s downward: a flick closes the sheet whatever the distance
const LAYOUT = Motion.layout // plain numbers for the worklet below

/**
 * A modal sheet from the bottom with a grabber: the Android `.codyncSheet`. Drag the grabber down to
 * close (a flick or 30% of the height), tap the dim area or press Back to close. The sheet slides on
 * the layout spring; under Reduce Motion it fades. Safe-area aware. It is a transparent system Modal
 * (own window, so it covers the status and navigation bars) that this component animates itself.
 */
export function Sheet({ visible, onClose, children }: Props) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const { height: windowHeight } = useWindowDimensions()
  const height = useSharedValue(windowHeight)
  const drag = useSharedValue(0)
  const exitVelocity = useSharedValue(0)
  const { mounted, open, reduced } = usePresence(visible, exitVelocity)

  useEffect(() => {
    if (!visible) return
    drag.set(0)
    exitVelocity.set(0)
  }, [visible, drag, exitVelocity])

  const pan = usePanGesture({
    activeOffsetY: 8,
    failOffsetX: [-24, 24],
    onUpdate: (event) => {
      'worklet'
      drag.set(Math.max(0, event.translationY))
    },
    onDeactivate: (event) => {
      'worklet'
      const h = Math.max(1, height.get())
      if (!event.canceled && (event.velocityY > FLICK || drag.get() > h * 0.3)) {
        // Hand the drag to the exit spring: the same position, now expressed as `open`, and its speed.
        if (!reduced) {
          exitVelocity.set(-event.velocityY / h)
          open.set(1 - drag.get() / h)
          drag.set(0)
        }
        scheduleOnRN(onClose)
      } else {
        drag.set(withSpring(0, { ...LAYOUT, velocity: event.velocityY }))
      }
    },
  })

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: reduced ? drag.get() : (1 - open.get()) * height.get() + drag.get() }],
    opacity: reduced ? open.get() : 1,
  }))
  const scrimStyle = useAnimatedStyle(() => ({ opacity: SCRIM * Math.max(0, open.get() - drag.get() / Math.max(1, height.get())) }))

  if (!mounted) return null
  return (
    <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.fill}>
        <Animated.View style={[styles.fill, styles.scrim, scrimStyle]} />
        <Pressable style={styles.fill} onPress={onClose} importantForAccessibility="no" accessibilityElementsHidden />
        <Animated.View
          onLayout={(event) => height.set(event.nativeEvent.layout.height)}
          style={[styles.sheet, { backgroundColor: colors.background, paddingBottom: insets.bottom, maxHeight: windowHeight - insets.top - 16 }, sheetStyle]}
          accessibilityViewIsModal
        >
          <GestureDetector gesture={pan}>
            <View style={styles.grabZone} accessibilityElementsHidden importantForAccessibility="no">
              <View style={[styles.grabber, { backgroundColor: alpha(colors.tertiary, 0.5) }]} />
            </View>
          </GestureDetector>
          <DismissModal.Provider value={onClose}>{children}</DismissModal.Provider>
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill },
  scrim: { backgroundColor: '#000000' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden' },
  grabZone: { height: 28, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 6 },
  grabber: { width: 36, height: 5, borderRadius: 3 },
})
