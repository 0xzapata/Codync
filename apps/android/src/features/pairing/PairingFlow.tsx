import { useEffect, useState } from 'react'
import { BackHandler, KeyboardAvoidingView, StyleSheet, View } from 'react-native'
import Animated, { FadeIn, FadeOut, SlideInLeft, SlideInRight, SlideOutLeft, SlideOutRight } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button } from '../../ui/Button'
import { Motion, useReducedMotion } from '../../ui/motion'
import { ScreenHeader } from '../../ui/ScreenHeader'
import { useColors } from '../../ui/theme'
import type { ComputerOS } from './install-commands'
import { InstallPage } from './InstallPage'
import { ScanPage } from './ScanPage'

type Step = 'install' | 'scan'

type Props = {
  /** Called once a computer is paired (the pairing route closes itself; onboarding leaves it to the root screen). */
  onPaired: () => void
  /** Leaves without pairing: Skip on the scan page, and the close button when the flow was opened from the computers list. */
  onSkip: () => void
  /** The back button on the first page (onboarding goes back to the welcome); omitted when opened from the computers list. */
  onBack?: () => void
}

const duration = Motion.layout.duration

/** Pair with a computer running codync-host, one thing per page: install it, then scan its code (PairingView.swift). */
export function PairingFlow({ onPaired, onSkip, onBack }: Props) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const reduced = useReducedMotion()
  const [step, setStep] = useState<Step>('install')
  const [os, setOS] = useState<ComputerOS>('mac')
  // The first page is simply there (its parent fades in); only a change of page slides.
  const [moved, setMoved] = useState(false)
  const scanning = step === 'scan'

  const go = (next: Step) => {
    setMoved(true)
    setStep(next)
  }
  // The system Back button walks the pages back like the header's back button.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (scanning) go('install')
      else onBack?.()
      return scanning || onBack !== undefined
    })
    return () => subscription.remove()
  })

  // Each page carries its own directions, since a leaving page animates with the props of its last render:
  // forward, install leaves to the left and scan arrives from the right; back, the reverse. Reduce Motion fades.
  const fade = { entering: FadeIn.duration(Motion.fade.duration), exiting: FadeOut.duration(Motion.fade.duration) }
  const install = reduced ? fade : { entering: SlideInLeft.duration(duration), exiting: SlideOutLeft.duration(duration) }
  const scan = reduced ? fade : { entering: SlideInRight.duration(duration), exiting: SlideOutRight.duration(duration) }

  return (
    <View style={[styles.flow, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <ScreenHeader
        title="Pair a computer"
        onBack={scanning ? () => go('install') : onBack}
        trailing={<Dots step={step} />}
      />
      <KeyboardAvoidingView behavior="padding" style={styles.flow}>
        <View style={styles.pages}>
          {scanning ? (
            <Animated.View key="scan" {...scan} style={StyleSheet.absoluteFill}>
              <ScanPage os={os} onPaired={onPaired} />
            </Animated.View>
          ) : (
            <Animated.View key="install" {...(moved ? install : { exiting: install.exiting })} style={StyleSheet.absoluteFill}>
              <InstallPage os={os} onOS={setOS} onNext={() => go('scan')} />
            </Animated.View>
          )}
        </View>
        {scanning ? (
          <Animated.View entering={FadeIn.duration(Motion.fade.duration)} exiting={FadeOut.duration(Motion.fade.duration)} style={styles.skip}>
            <Button label="Skip" kind="secondary" onPress={onSkip} />
          </Animated.View>
        ) : null}
      </KeyboardAvoidingView>
    </View>
  )
}

/** Two capsules: step 1 of 2 or 2 of 2. */
function Dots({ step }: { step: Step }) {
  const colors = useColors()
  return (
    <View style={styles.dots} accessible accessibilityLabel={step === 'install' ? 'Step 1 of 2' : 'Step 2 of 2'}>
      <View style={[styles.dot, { backgroundColor: colors.text }]} />
      <View style={[styles.dot, { backgroundColor: step === 'scan' ? colors.text : colors.accentDim }]} />
    </View>
  )
}

const styles = StyleSheet.create({
  flow: { flex: 1 },
  pages: { flex: 1, overflow: 'hidden' },
  skip: { paddingHorizontal: 24, paddingBottom: 12 },
  dots: { flexDirection: 'row', gap: 6, marginRight: 14 },
  dot: { width: 18, height: 4, borderRadius: 2 },
})
