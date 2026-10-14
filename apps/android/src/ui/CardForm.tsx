import type { ReactNode } from 'react'
import { ScrollView, StyleSheet } from 'react-native'
import { useColors } from './theme'

/** A scrolling page of cards: the replacement for a settings list. No scroll bar, like every Codync scroll view. */
export function CardForm({ children }: { children: ReactNode }) {
  const colors = useColors()
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  )
}

const styles = StyleSheet.create({ content: { padding: 20, gap: 32 } })
