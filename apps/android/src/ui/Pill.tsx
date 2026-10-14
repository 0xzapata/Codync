import { StyleSheet, Text, View } from 'react-native'
import { alpha, useColors } from './theme'

type Props = {
  label: string
  /** `neutral` is a grey capsule; `attention` (needs you), `danger` and `success` tint the fill and the text. */
  tone?: 'neutral' | 'attention' | 'danger' | 'success'
}

/** A status chip: a filled capsule with no border. */
export function Pill({ label, tone = 'neutral' }: Props) {
  const colors = useColors()
  const ink = tone === 'attention' ? colors.attention : tone === 'danger' ? colors.danger : tone === 'success' ? colors.added : colors.secondary
  const fill = tone === 'neutral' ? colors.bubbleUser : alpha(ink, 0.16)
  return (
    <View style={[styles.pill, { backgroundColor: fill }]}>
      <Text style={[styles.label, { color: tone === 'neutral' ? colors.text : ink }]}>{label}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  pill: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  label: { fontSize: 12, fontWeight: '600' },
})
