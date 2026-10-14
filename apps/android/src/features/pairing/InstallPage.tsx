import { Fragment } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated'
import { Button } from '../../ui/Button'
import { CharacterAvatar } from '../../ui/CharacterAvatar'
import { Icon } from '../../ui/Icon'
import { Motion } from '../../ui/motion'
import { useColors } from '../../ui/theme'
import { CommandBlock } from './CommandBlock'
import { DemoLink } from './DemoLink'
import { ALL_OPTIONS, INSTALL_STEPS, type ComputerOS } from './install-commands'
import { SegmentedChoice } from './SegmentedChoice'

const FADE = FadeIn.duration(Motion.fade.duration)
const OPTIONS: { id: ComputerOS; label: string }[] = [
  { id: 'mac', label: 'Mac' },
  { id: 'linux', label: 'Linux' },
]

/** Step 1: put Codync on the computer. Mac or Linux, the same commands as the iPhone page, each with a copy button. */
export function InstallPage({ os, onOS, onNext }: { os: ComputerOS; onOS: (os: ComputerOS) => void; onNext: () => void }) {
  const colors = useColors()
  const { steps, note } = INSTALL_STEPS[os]
  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* A bot on the computer's screen: that is where it lives. */}
        <View style={styles.hero} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Icon name="laptopcomputer" size={150} color={colors.tertiary} />
          <View style={styles.heroBot}>
            <CharacterAvatar shape="blob" color="blue" size={52} mood="working" />
          </View>
        </View>

        <View style={styles.text}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{'Install Codync\non your computer'}</Text>
          <Text style={[styles.body, { color: colors.secondary }]}>Your bots run there. This phone is how you talk to them.</Text>
        </View>

        <SegmentedChoice value={os} options={OPTIONS} onChange={onOS} />

        <Animated.View layout={LinearTransition.duration(Motion.layout.duration)} style={styles.commands}>
          {/* Copied here, pasted on the computer (a message to yourself works). A switch of system fades the new commands in. */}
          {steps.map((step) => (
            <Fragment key={`${os}-${step.hint}`}>
              <Animated.Text entering={FADE} style={[styles.hint, { color: colors.secondary }]}>{step.hint}</Animated.Text>
              <Animated.View entering={FADE}><CommandBlock command={step.command} /></Animated.View>
            </Fragment>
          ))}
          <Animated.Text key={`${os}-note`} entering={FADE} style={[styles.note, { color: colors.secondary }]}>{note}</Animated.Text>
          <Text style={[styles.hint, { color: colors.secondary }]}>{ALL_OPTIONS.hint}</Text>
          <CommandBlock command={ALL_OPTIONS.command} />
        </Animated.View>

        <DemoLink />
      </ScrollView>
      <View style={styles.action}>
        <Button label="Continue" onPress={onNext} haptic />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { paddingHorizontal: 24, paddingBottom: 16, gap: 24 },
  hero: { alignItems: 'center', justifyContent: 'center', paddingTop: 8 },
  heroBot: { position: 'absolute', top: 58 },
  text: { gap: 10 },
  title: { fontSize: 30, fontWeight: '600', letterSpacing: -0.5, lineHeight: 36 },
  body: { fontSize: 17, lineHeight: 24 },
  commands: { gap: 10 },
  hint: { fontSize: 13 },
  note: { fontSize: 15, lineHeight: 21 },
  action: { paddingHorizontal: 24, paddingBottom: 12 },
})
