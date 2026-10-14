export type RootScreen = 'welcome' | 'pair' | 'main'

/**
 * What the app shows first (RootView.swift): the welcome, then pairing, until a computer is paired or setup was
 * skipped once. `completed` is the persisted milestone: it outlives forgetting every computer.
 */
export function rootScreen({ computers, welcomed, completed }: { computers: number; welcomed: boolean; completed: boolean }): RootScreen {
  if (computers > 0 || completed) return 'main'
  return welcomed ? 'pair' : 'welcome'
}
