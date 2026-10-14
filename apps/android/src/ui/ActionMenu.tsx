import type { ReactNode } from 'react'

export type ActionMenuItem = { title: string; destructive?: boolean; onPress: () => void }

type Props = {
  items: ActionMenuItem[]
  /** The trigger the menu opens from. */
  children: ReactNode
}

/**
 * The system popup menu (Android's native DropdownMenu), never a hand-built overlay.
 * @expo/ui 57 ships `@expo/ui/jetpack-compose` `DropdownMenu`, but only as a transitive
 * dependency of expo-router and with no install of its own (no `Host`, no native module in this app), and
 * this unit may add no dependency other than react-native-svg. It is a stub until @expo/ui becomes a
 * dependency: it renders nothing, so a screen cannot ship a fake menu by accident.
 */
export function ActionMenu(_props: Props): ReactNode {
  return null
}
