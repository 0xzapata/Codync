type Pair = { light: string; dark: string }

/**
 * Black and white: a pure black (or white) ground, grey bubbles, and color that comes only from
 * the bots; amber marks "needs you" and red marks errors. Same names and values as the iOS
 * `Palette` (Theme.swift) and the desktop theme.css.
 */
export const Palette = {
  background: { light: '#FFFFFF', dark: '#0A0A0A' },
  surface: { light: '#F4F4F4', dark: '#141414' },
  bubbleAgent: { light: '#F0F0F0', dark: '#1C1C1C' },
  bubbleUser: { light: '#E2E2E2', dark: '#363636' },
  border: { light: '#E6E6E6', dark: '#262626' },
  text: { light: '#141414', dark: '#F2F2F2' },
  secondary: { light: '#6B6B6B', dark: '#9A9A9A' },
  tertiary: { light: '#767676', dark: '#929292' },
  /** Ink used for fills (primary buttons, the send button, unread badges). */
  accentFill: { light: '#000000', dark: '#FFFFFF' },
  /** Ink readable as text and tint on the background. */
  accent: { light: '#000000', dark: '#FFFFFF' },
  onAccent: { light: '#FFFFFF', dark: '#000000' },
  accentDim: { light: '#D9D9D9', dark: '#333333' },
  danger: { light: '#C23A2B', dark: '#F0A7A7' },
  warning: { light: '#F0A030', dark: '#F0A030' },
  /** A bot that needs you: readable amber in both modes. */
  attention: { light: '#936000', dark: '#ECAF52' },
  codeBackground: { light: '#F4F4F4', dark: '#111111' },
  added: { light: '#2E7D32', dark: '#8FD18B' },
  removed: { light: '#C62828', dark: '#F0A7A7' },
} as const satisfies Record<string, Pair>

export type PaletteToken = keyof typeof Palette
export type Colors = Record<PaletteToken, string>

export const resolvePalette = (scheme: 'light' | 'dark'): Colors =>
  Object.fromEntries(Object.entries(Palette).map(([token, pair]) => [token, pair[scheme]])) as Colors

/** `#RRGGBB` plus an opacity (0...1) as `#RRGGBBAA`. */
export function alpha(hex: string, opacity: number): string {
  return hex + Math.round(opacity * 255).toString(16).padStart(2, '0')
}

export const AVATAR_SWATCHES = [
  { id: 'black', label: 'Black', hex: '#2B2B2B' },
  { id: 'brown', label: 'Brown', hex: '#936439' },
  { id: 'red', label: 'Red', hex: '#FF263C' },
  { id: 'orange', label: 'Orange', hex: '#FF6700' },
  { id: 'yellow', label: 'Yellow', hex: '#FF9800' },
  { id: 'green', label: 'Green', hex: '#00C972' },
  { id: 'cyan', label: 'Cyan', hex: '#00BCA6' },
  { id: 'blue', label: 'Blue', hex: '#1084FE' },
  { id: 'violet', label: 'Violet', hex: '#9159FE' },
  { id: 'magenta', label: 'Magenta', hex: '#FF309B' },
  { id: 'gray', label: 'Gray', hex: '#777777' },
] as const

export type AvatarColorId = (typeof AVATAR_SWATCHES)[number]['id']

export const AVATAR_SHAPES = ['blob', 'pebble', 'squircle', 'tablet', 'wedge', 'hex', 'cloud', 'teardrop'] as const
export type AvatarShape = (typeof AVATAR_SHAPES)[number]

export type AvatarMood = 'idle' | 'working' | 'needsInput'

/** The swatch hex for an id; an unknown id is blue, like iOS `AvatarPalette.color`. */
export function avatarColor(id: string): string {
  return (AVATAR_SWATCHES.find((swatch) => swatch.id === id) ?? AVATAR_SWATCHES[7]).hex
}
