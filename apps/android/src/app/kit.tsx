import { useRouter } from 'expo-router'
import { useState, type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { ActionMenu } from '../ui/ActionMenu'
import { Button } from '../ui/Button'
import { CardForm } from '../ui/CardForm'
import { CardSection } from '../ui/CardSection'
import { CharacterAvatar } from '../ui/CharacterAvatar'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { ICONS, type IconName } from '../ui/icons'
import { ModalHeader } from '../ui/ModalHeader'
import { Pill } from '../ui/Pill'
import { ScreenHeader } from '../ui/ScreenHeader'
import { Sheet } from '../ui/Sheet'
import { Spinner } from '../ui/Spinner'
import { ThinkingOrb, type OrbState } from '../ui/ThinkingOrb'
import { Toggle } from '../ui/Toggle'
import { ValueRow } from '../ui/ValueRow'
import { AVATAR_SHAPES, AVATAR_SWATCHES, useColors, type AvatarMood } from '../ui/theme'

// A temporary screen for looking at the shared UI kit on a phone; pairing replaces the home link to it.

const MOODS: AvatarMood[] = ['idle', 'working', 'needsInput']
const ORB_STATES: OrbState[] = ['working', 'searching', 'listening', 'connecting', 'shaping']

export default function Kit() {
  const colors = useColors()
  const router = useRouter()
  const [sheet, setSheet] = useState(false)
  const [dialog, setDialog] = useState(false)
  const [notify, setNotify] = useState(true)
  const [haptics, setHaptics] = useState(false)
  const [last, setLast] = useState('nothing yet')

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScreenHeader title="UI kit" onBack={() => router.back()} trailing={<IconButton icon="ellipsis" accessibilityLabel="More" onPress={() => setLast('More')} />} />
      <CardForm>
        <Block title="Avatars: 8 shapes, 3 moods">
          {MOODS.map((mood, row) => (
            <View key={mood} style={styles.line}>
              {AVATAR_SHAPES.map((shape, column) => (
                <CharacterAvatar key={shape} shape={shape} color={AVATAR_SWATCHES[(row * 3 + column) % AVATAR_SWATCHES.length]!.id} size={36} mood={mood} />
              ))}
            </View>
          ))}
          <Caption>idle, working, needsInput. Sizes 16, 24, 44, 64:</Caption>
          <View style={styles.line}>
            {[16, 24, 44, 64].map((size) => (
              <CharacterAvatar key={size} shape="squircle" color="blue" size={size} mood="working" />
            ))}
          </View>
        </Block>

        <Block title="Thinking orb">
          {[16, 64].map((size) => (
            <View key={size} style={styles.line}>
              {ORB_STATES.map((state) => (
                <View key={state} style={styles.cell}>
                  <ThinkingOrb state={state} size={size} />
                  {size === 64 ? <Caption>{state}</Caption> : null}
                </View>
              ))}
            </View>
          ))}
          <View style={styles.line}>
            <Spinner size={14} />
            <Spinner size={24} />
            <Caption>Spinner</Caption>
          </View>
        </Block>

        <Block title="Buttons">
          <View style={styles.line}>
            <IconButton icon="plus" accessibilityLabel="Add" onPress={() => setLast('Add')} haptic />
            <IconButton icon="doc.on.doc" accessibilityLabel="Copy" onPress={() => setLast('Copy')} />
            <IconButton icon="trash" accessibilityLabel="Delete" onPress={() => setLast('Delete')} color={colors.danger} />
            <IconButton icon="gear" accessibilityLabel="Disabled" onPress={() => setLast('never')} disabled />
          </View>
          <Button label="Primary" onPress={() => setLast('Primary')} haptic />
          <Button label="Secondary" kind="secondary" onPress={() => setLast('Secondary')} />
          <Button label="Destructive" kind="destructive" onPress={() => setLast('Destructive')} />
          <Button label="Disabled" onPress={() => setLast('never')} disabled />
          <View style={styles.line}>
            <Pill label="Idle" />
            <Pill label="Needs you" tone="attention" />
            <Pill label="Failed" tone="danger" />
            <Pill label="Done" tone="success" />
          </View>
          <ActionMenu items={[{ title: 'Rename', onPress: () => setLast('Rename') }]}>
            <Caption>ActionMenu is a stub until @expo/ui is a dependency</Caption>
          </ActionMenu>
        </Block>

        <Block title="Overlays">
          <Button label="Open sheet" kind="secondary" onPress={() => setSheet(true)} />
          <Button label="Open dialog" kind="secondary" onPress={() => setDialog(true)} />
          <Caption>Last action: {last}</Caption>
        </Block>

        <Block title="Icons">
          <View style={styles.line}>
            {(Object.keys(ICONS) as IconName[]).map((name) => (
              <Icon key={name} name={name} size={24} color={colors.text} />
            ))}
          </View>
        </Block>

        <CardSection title="Notifications" footer="Alerts stay off while the app is open.">
          <Toggle label="Needs you" value={notify} onValueChange={setNotify} />
          <Toggle label="Haptics" value={haptics} onValueChange={setHaptics} />
          <Toggle label="Disabled" value onValueChange={setHaptics} disabled />
        </CardSection>
        <CardSection title="Computer" accessory={<IconButton icon="arrow.clockwise" accessibilityLabel="Refresh" onPress={() => setLast('Refresh')} size={32} />}>
          <ValueRow label="Name" value="Work laptop" />
          <ValueRow label="Connection" detail="Through the relay, end to end encrypted" value={<Pill label="Online" tone="success" />} />
          <ValueRow label="Version" value="2.16.0" />
        </CardSection>
      </CardForm>

      <Sheet visible={sheet} onClose={() => setSheet(false)}>
        <ModalHeader title="Sheet" />
        <View style={styles.sheetBody}>
          <Text style={{ color: colors.secondary, fontSize: 15 }}>Drag the grabber down, tap outside, or press Back to close.</Text>
          <Button label="Done" onPress={() => setSheet(false)} />
        </View>
      </Sheet>

      <Dialog
        visible={dialog}
        onClose={() => setDialog(false)}
        title="Remove this computer?"
        message="Its bots stay on the computer. You can pair again later."
        actions={[{ title: 'Remove', destructive: true, onPress: () => setLast('Remove') }]}
      />
    </View>
  )
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  const colors = useColors()
  return (
    <View style={styles.block}>
      <Text style={[styles.heading, { color: colors.text }]}>{title}</Text>
      {children}
    </View>
  )
}

function Caption({ children }: { children: ReactNode }) {
  const colors = useColors()
  return <Text style={{ color: colors.secondary, fontSize: 12 }}>{children}</Text>
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  block: { gap: 12 },
  heading: { fontSize: 15, fontWeight: '600' },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  cell: { alignItems: 'center', gap: 4 },
  sheetBody: { padding: 20, gap: 16 },
})
