import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useColors } from './theme'

type Props = {
  label: string
  /** One optional line of explanation under the label. */
  detail?: string
  /** The trailing slot: a string is set in the secondary color; pass a node for a control. */
  value?: ReactNode
}

/** Label on the left, value on the right. */
export function ValueRow({ label, detail, value }: Props) {
  const colors = useColors()
  return (
    <View style={styles.row}>
      <View style={styles.text}>
        <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
        {detail ? <Text style={[styles.detail, { color: colors.secondary }]}>{detail}</Text> : null}
      </View>
      {typeof value === 'string' ? <Text style={[styles.label, { color: colors.secondary }]}>{value}</Text> : value}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { flex: 1, gap: 3 },
  label: { fontSize: 16 },
  detail: { fontSize: 12, lineHeight: 17 },
})
