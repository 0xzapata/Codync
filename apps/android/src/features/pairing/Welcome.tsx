import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import Animated, { Easing, FadeIn, FadeOut, cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSpring, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button } from '../../ui/Button'
import { CharacterAvatar } from '../../ui/CharacterAvatar'
import { Motion, useReducedMotion } from '../../ui/motion'
import { useColors } from '../../ui/theme'
import { DemoLink } from './DemoLink'
import { Rise } from './Rise'

type Member = { shape: string; color: string; size: number; x: number; y: number; mood: 'idle' | 'working' | 'needsInput' }

// Five bots bobbing out of step: the "persistent, named" part of the pitch, without words (WelcomeView.swift `Crew`).
const CREW: Member[] = [
  { shape: 'blob', color: 'blue', size: 92, x: 0, y: 0, mood: 'working' },
  { shape: 'squircle', color: 'orange', size: 64, x: -104, y: -34, mood: 'idle' },
  { shape: 'teardrop', color: 'violet', size: 58, x: 100, y: -46, mood: 'working' },
  { shape: 'hex', color: 'green', size: 48, x: -76, y: 64, mood: 'idle' },
  { shape: 'cloud', color: 'magenta', size: 52, x: 84, y: 58, mood: 'needsInput' },
]
const CREW_HEIGHT = 170
const BOB = { duration: 2400, easing: Easing.inOut(Easing.sin) }
const FADE = { duration: Motion.fade.duration, easing: Motion.fade.easing }

/** First launch, before any setup: who the bots are, a glimpse of talking to one, one way forward. */
export function Welcome({ onStart }: { onStart: () => void }) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const reduced = useReducedMotion()
  // 0 = nothing yet ... 4 = everything shown. Each beat enters in turn; Reduce Motion shows it all at once.
  const [beat, setBeat] = useState(reduced ? 4 : 0)

  useEffect(() => {
    if (reduced) return setBeat(4)
    const timers = [1, 2, 3, 4].map((next) => setTimeout(() => setBeat(next), 150 + (next - 1) * 280))
    return () => timers.forEach(clearTimeout)
  }, [reduced])

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.spacer} />
      <View style={styles.crew} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {CREW.map((member, index) => (
          <CrewMember key={member.shape} member={member} index={index} shown={beat >= 1} />
        ))}
      </View>
      <View style={styles.spacer} />
      <ChatGlimpse shown={beat >= 2} />
      <Rise shown={beat >= 3} style={styles.pitch}>
        <Text style={[styles.title, { color: colors.text }]}>{'Your coding agents,\nas teammates.'}</Text>
        <Text style={[styles.body, { color: colors.secondary }]}>Give each one a name and a project. They work on your computer while you're away.</Text>
        <DemoLink />
      </Rise>
      <Rise shown={beat >= 4} style={styles.action}>
        <Button label="Get started" onPress={onStart} haptic />
      </Rise>
    </ScrollView>
  )
}

function CrewMember({ member, index, shown }: { member: Member; index: number; shown: boolean }) {
  const reduced = useReducedMotion()
  const enter = useSharedValue(0)
  const bob = useSharedValue(0)

  useEffect(() => {
    if (!shown) return enter.set(0)
    enter.set(reduced ? withTiming(1, FADE) : withDelay(index * 70, withSpring(1, Motion.layout)))
  }, [shown, reduced, index, enter])

  useEffect(() => {
    if (!shown || reduced) return bob.set(0)
    bob.set(withDelay(index * 200, withRepeat(withTiming(1, BOB), -1, true)))
    return () => cancelAnimation(bob)
  }, [shown, reduced, index, bob])

  const style = useAnimatedStyle(() => ({
    opacity: enter.get(),
    transform: [{ translateY: (bob.get() * 2 - 1) * 5 }, { scale: reduced ? 1 : 0.3 + 0.7 * enter.get() }],
  }))
  return (
    <Animated.View style={[styles.member, { marginLeft: member.x - member.size / 2, marginTop: member.y - member.size / 2 }, style]}>
      <CharacterAvatar shape={member.shape} color={member.color} size={member.size} mood={member.mood} />
    </Animated.View>
  )
}

/** One exchange, played once: you ask, a bot works, a bot answers. */
function ChatGlimpse({ shown }: { shown: boolean }) {
  const colors = useColors()
  const reduced = useReducedMotion()
  const [replied, setReplied] = useState(false)

  useEffect(() => {
    if (!shown) return
    const timer = setTimeout(() => setReplied(true), reduced ? 0 : 1600)
    return () => clearTimeout(timer)
  }, [shown, reduced])

  return (
    <View style={styles.chat} accessible accessibilityLabel="Example: you ask a bot to fix the flaky login test, and it answers that the tests pass.">
      <Rise shown={shown} style={styles.you}>
        <Text style={[styles.bubble, { color: colors.text, backgroundColor: colors.bubbleUser }]}>Fix the flaky login test</Text>
      </Rise>
      <Rise shown={shown} style={styles.bot}>
        <CharacterAvatar shape="blob" color="blue" size={28} mood={replied ? 'idle' : 'working'} />
        {replied ? (
          <Animated.View key="done" entering={FadeIn.duration(Motion.morph.duration)} style={styles.shrink}>
            <Text style={[styles.bubble, { color: colors.text, backgroundColor: colors.bubbleAgent }]}>Done. It raced the session refresh; tests pass on fix/login.</Text>
          </Animated.View>
        ) : (
          <Animated.Text key="working" exiting={FadeOut.duration(Motion.fade.duration)} style={[styles.working, { color: colors.tertiary }]}>
            Working…
          </Animated.Text>
        )}
      </Rise>
    </View>
  )
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, paddingHorizontal: 24 },
  spacer: { flexGrow: 1, minHeight: 24 },
  crew: { height: CREW_HEIGHT },
  member: { position: 'absolute', left: '50%', top: CREW_HEIGHT / 2 },
  chat: { gap: 10, marginBottom: 24 },
  you: { alignSelf: 'flex-end' },
  bot: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  shrink: { flexShrink: 1 },
  bubble: { fontSize: 15, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18, overflow: 'hidden' },
  working: { fontSize: 15, paddingBottom: 8 },
  pitch: { gap: 10 },
  title: { fontSize: 34, fontWeight: '600', letterSpacing: -0.6, lineHeight: 40 },
  body: { fontSize: 17, lineHeight: 24 },
  action: { marginTop: 32, marginBottom: 4 },
})
