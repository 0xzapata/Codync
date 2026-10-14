import { CameraView, useCameraPermissions } from 'expo-camera'
import { useEffect, useRef, useState } from 'react'
import { AppState, Linking, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { IconButton } from '../../ui/IconButton'
import { Motion } from '../../ui/motion'
import { PressScale } from '../../ui/PressScale'
import { Spinner } from '../../ui/Spinner'
import { alpha, useColors } from '../../ui/theme'
import { appModel } from '../../model/app-model'
import { CommandBlock } from './CommandBlock'
import type { ComputerOS } from './install-commands'
import { LINUX_PAIR_COMMAND } from './install-commands'
import { isScannedCode } from './link'

const FADE_IN = FadeIn.duration(Motion.fade.duration)
const FADE_OUT = FadeOut.duration(Motion.fade.duration)
const LAYOUT = LinearTransition.duration(Motion.layout.duration)

/** Step 2: scan the code the computer shows, or paste its link. Calls `onPaired` once the computer is saved. */
export function ScanPage({ os, onPaired }: { os: ComputerOS; onPaired: () => void }) {
  const colors = useColors()
  const scheme = appModel.scheme
  const [permission, requestPermission, refreshPermission] = useCameraPermissions()
  const [pasted, setPasted] = useState('')
  const [pairing, setPairing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Bumped after a failed pair so the camera starts looking again. */
  const [attempt, setAttempt] = useState(0)
  const [cameraFailed, setCameraFailed] = useState(false)
  const handled = useRef(false)
  const status = permission?.status

  useEffect(() => {
    if (status === 'undetermined') void requestPermission()
  }, [status, requestPermission])

  // Coming back from Settings: show whether the camera is allowed now.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => state === 'active' && void refreshPermission())
    return () => subscription.remove()
  }, [refreshPermission])

  const pair = async (text: string) => {
    setError(null)
    setPairing(true)
    try {
      await appModel.paired.pair(text.trim())
      setPasted('')
      onPaired()
    } catch (e) {
      handled.current = false
      setAttempt((n) => n + 1)
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setPairing(false)
    }
  }

  const onScan = ({ data }: { data: string }) => {
    if (handled.current || !isScannedCode(data, scheme)) return
    handled.current = true // stop after the first hit
    void pair(data)
  }

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" showsVerticalScrollIndicator={false}>
      <View style={styles.text}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Scan the pairing code</Text>
        <Text style={[styles.body, { color: colors.secondary }]}>
          {os === 'mac' ? 'On your Mac, click Codync in the menu bar, then Pair iPhone. Its code works for Android too.' : 'On your computer, run this in a terminal:'}
        </Text>
        {os === 'linux' ? <CommandBlock command={LINUX_PAIR_COMMAND} /> : null}
      </View>

      <View style={[styles.viewfinder, { backgroundColor: colors.surface }]}>
        {status === 'granted' && !cameraFailed ? (
          <CameraView
            key={attempt}
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={pairing ? undefined : onScan}
            onMountError={() => setCameraFailed(true)}
            accessibilityLabel="Camera: point it at the pairing code"
          />
        ) : (
          <NoCamera
            kind={cameraFailed ? 'broken' : status === undefined ? 'waiting' : permission?.canAskAgain === false ? 'blocked' : 'ask'}
            onAsk={() => void requestPermission()}
          />
        )}
        {pairing ? (
          <Animated.View entering={FADE_IN} exiting={FADE_OUT} style={[styles.pairing, { backgroundColor: alpha(colors.background, 0.7) }]}>
            <Spinner size={28} label="Pairing" />
          </Animated.View>
        ) : null}
      </View>

      <View style={[styles.paste, { backgroundColor: colors.surface }]}>
        <TextInput
          value={pasted}
          onChangeText={setPasted}
          onSubmitEditing={() => pasted.trim() && !pairing && void pair(pasted)}
          placeholder={`Or paste a ${scheme}://pair link`}
          placeholderTextColor={colors.tertiary}
          accessibilityLabel="Pairing link"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          style={[styles.input, { color: colors.text }]}
        />
        <IconButton icon="arrow.right" accessibilityLabel="Pair" onPress={() => void pair(pasted)} disabled={!pasted.trim() || pairing} />
      </View>

      {error ? (
        <Animated.View entering={FADE_IN} exiting={FADE_OUT} layout={LAYOUT} style={styles.error}>
          <Text accessibilityLiveRegion="polite" style={[styles.small, { color: colors.danger }]}>{error}</Text>
          {/* The usual cause: the phone has no road to the computer yet. */}
          <View style={styles.hintRow}>
            <Icon name="wifi.exclamationmark" size={16} color={colors.secondary} />
            <Text style={[styles.small, styles.fill, { color: colors.secondary }]}>
              Check that this phone and the computer are on the same Wi-Fi or both on Tailscale, or that “Reach from anywhere” is on in Codync on the computer.
            </Text>
          </View>
        </Animated.View>
      ) : null}

      {/* How it connects is never a choice here: every paired computer gets every route. */}
      <View style={styles.footer}>
        <View style={styles.hintRow}>
          <Icon name="lock.fill" size={16} color={colors.tertiary} />
          <Text style={[styles.small, styles.fill, { color: colors.tertiary }]}>
            Connects on Wi-Fi, over Tailscale, or from anywhere through Cloudflare, on its own. End-to-end encrypted.
          </Text>
        </View>
        <PressScale accessibilityRole="link" onPress={() => Linking.openURL('https://tailscale.com/download').catch(() => undefined)} style={styles.hintRow}>
          <Icon name="arrow.up.right" size={16} color={colors.tertiary} />
          <Text style={[styles.small, styles.fill, { color: colors.tertiary }]}>Use Tailscale? Direct and faster away from home.</Text>
        </PressScale>
      </View>
    </ScrollView>
  )
}

type NoCameraKind = 'waiting' | 'ask' | 'blocked' | 'broken'

/** What fills the viewfinder when there is no camera picture: permission not asked, denied (with a way to Settings), or no camera. */
function NoCamera({ kind, onAsk }: { kind: NoCameraKind; onAsk: () => void }) {
  const colors = useColors()
  if (kind === 'waiting') return null
  const words = {
    ask: 'Allow the camera to scan the pairing code.',
    blocked: 'Camera access is off for Codync. Turn it on in Settings, or paste the link below.',
    broken: 'Camera not available. Paste the link below.',
  }[kind]
  return (
    <View style={styles.noCamera}>
      <Icon name="qrcode.viewfinder" size={44} color={colors.tertiary} />
      <Text style={[styles.small, { color: colors.tertiary, textAlign: 'center' }]}>{words}</Text>
      {kind === 'ask' ? <Button label="Allow camera" kind="secondary" onPress={onAsk} /> : null}
      {kind === 'blocked' ? <Button label="Open Settings" kind="secondary" onPress={() => void Linking.openSettings()} /> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 24, paddingBottom: 24, gap: 24 },
  text: { gap: 10 },
  title: { fontSize: 30, fontWeight: '600', letterSpacing: -0.5, lineHeight: 36 },
  body: { fontSize: 17, lineHeight: 24 },
  viewfinder: { aspectRatio: 1, borderRadius: 24, overflow: 'hidden' },
  pairing: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  noCamera: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  paste: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, paddingLeft: 14, paddingRight: 4, paddingVertical: 4 },
  input: { flex: 1, fontFamily: 'monospace', fontSize: 15, paddingVertical: 8 },
  error: { gap: 6 },
  footer: { gap: 8 },
  hintRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  fill: { flex: 1 },
  small: { fontSize: 13, lineHeight: 18 },
})
