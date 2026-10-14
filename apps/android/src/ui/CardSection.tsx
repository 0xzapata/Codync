import { Children, Fragment, type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Hairline } from './Hairline'
import { useColors } from './theme'

type Props = {
  title?: string
  footer?: string
  /** Trailing controls on the heading's line (add, refresh, clear). */
  accessory?: ReactNode
  children: ReactNode
}

/**
 * A titled group of rows: a small bold heading over a filled, rounded group (no border) whose rows are
 * split by inset hairlines. Rows are `ValueRow`, `Toggle` and the like.
 */
export function CardSection({ title, footer, accessory, children }: Props) {
  const colors = useColors()
  const rows = Children.toArray(children)
  return (
    <View style={styles.section}>
      {title ? (
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{title}</Text>
          {accessory}
        </View>
      ) : null}
      <View style={[styles.group, { backgroundColor: colors.surface }]}>
        {rows.map((row, index) => (
          <Fragment key={index}>
            <View style={styles.row}>{row}</View>
            {index < rows.length - 1 ? <View style={styles.inset}><Hairline /></View> : null}
          </Fragment>
        ))}
      </View>
      {footer ? <Text style={[styles.footer, { color: colors.secondary }]}>{footer}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 2 },
  title: { flex: 1, fontSize: 15, fontWeight: '600' },
  group: { borderRadius: 16, overflow: 'hidden' },
  row: { minHeight: 32, paddingHorizontal: 16, paddingVertical: 14, justifyContent: 'center' },
  inset: { paddingHorizontal: 16 },
  footer: { fontSize: 12, lineHeight: 17, paddingHorizontal: 2 },
})
