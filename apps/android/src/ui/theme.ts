import { useColorScheme } from 'react-native'
import { resolvePalette, type Colors } from './palette.ts'

// The tokens, swatches and shapes live in palette.ts (no react-native import, so `node --test` can load them).
export * from './palette.ts'

const LIGHT = resolvePalette('light')
const DARK = resolvePalette('dark')

/** The palette resolved for the current color scheme. */
export function useColors(): Colors {
  return useColorScheme() === 'dark' ? DARK : LIGHT
}
