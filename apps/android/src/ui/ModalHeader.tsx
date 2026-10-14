import { StyleSheet, Text, View } from 'react-native'
import type { ReactNode } from 'react'
import { IconButton } from './IconButton'
import { useDismissModal } from './modal-context'
import { useColors } from './theme'

type Props = {
  title: string
  /** `start` (default) puts the title on the left like the iPhone sheets; `center` centers it. */
  align?: 'start' | 'center'
  /** Actions before the close button. */
  trailing?: ReactNode
  /** Defaults to closing the `Sheet` this header is in. */
  onClose?: () => void
}

/** A modal's title row: the title, optional trailing actions, and a close button. */
export function ModalHeader({ title, align = 'start', trailing, onClose }: Props) {
  const colors = useColors()
  const dismiss = useDismissModal()
  const close = onClose ?? dismiss ?? undefined
  return (
    <View style={styles.row}>
      <Text
        numberOfLines={1}
        accessibilityRole="header"
        style={[styles.title, align === 'center' && styles.center, { color: colors.text }]}
      >
        {title}
      </Text>
      {trailing}
      {close ? <IconButton icon="xmark" accessibilityLabel="Close" onPress={close} /> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 20, paddingRight: 12 },
  title: { flex: 1, fontSize: 17, fontWeight: '600' },
  // Centered over the whole row: the same inset on both sides keeps it centered whatever sits on the right.
  center: { textAlign: 'center', paddingLeft: 36 },
})
