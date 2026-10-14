import * as Clipboard from 'expo-clipboard'
import { useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { IconButton } from '../../ui/IconButton'
import { useColors } from '../../ui/theme'

/** A terminal command with a copy button; the icon turns into a check for a moment. */
export function CommandBlock({ command }: { command: string }) {
  const colors = useColors()
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])

  return (
    <View style={[styles.block, { backgroundColor: colors.codeBackground }]}>
      <Text selectable style={[styles.command, { color: colors.text }]}>{command}</Text>
      <IconButton
        icon={copied ? 'checkmark' : 'doc.on.doc'}
        accessibilityLabel={copied ? 'Copied' : 'Copy'}
        onPress={() => void Clipboard.setStringAsync(command).then(() => setCopied(true), () => undefined)}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  block: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderRadius: 12, paddingLeft: 14, paddingRight: 4, paddingVertical: 4 },
  command: { flex: 1, fontFamily: 'monospace', fontSize: 13, paddingVertical: 6 },
})
