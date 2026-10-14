import { Easing, cubicBezier, useReducedMotion } from 'react-native-reanimated'

type Bezier = readonly [number, number, number, number]

/** A timing preset: `easing` for `withTiming`, `css` for the `transition*` style props. */
function timing(duration: number, bezier: Bezier) {
  return { duration, easing: Easing.bezier(...bezier), css: cubicBezier(...bezier) }
}

const EASE: Bezier = [0.25, 0.1, 0.25, 1]
const OUT: Bezier = [0.22, 1, 0.36, 1]

/** Grok Bot's motion, as in the iOS `Motion` (Motion.swift) and the desktop theme.css: one place, so every component animates the same. */
export const Motion = {
  /** Hover and selection fills, chips. */
  hover: timing(120, EASE),
  /** A view switched in or out. */
  fade: timing(120, EASE),
  /** Press feedback lands almost at once. */
  press: timing(50, EASE),
  /** Icon and glyph swaps, the switch thumb. */
  morph: timing(200, OUT),
  /** Size and layout changes, sheets: the critically damped 0.3 s spring (no bounce). */
  layout: { duration: 300, dampingRatio: 1 },
  /** A new chat message and its scroll: slower, still no bounce. */
  conversation: { duration: 420, dampingRatio: 1 },
  pressScale: 0.98,
} as const

/** Reduce Motion: the reduced variant of every preset drops movement and keeps opacity and color changes. */
export { useReducedMotion }

type Animatable = 'transform' | 'opacity' | 'backgroundColor'

/**
 * Style props for a CSS transition of `properties` with `preset`. Under Reduce Motion movement
 * (`transform`) is instant and color/opacity changes keep their duration: fewer and gentler, not zero.
 */
export function transition(preset: Pick<typeof Motion.hover, 'duration' | 'css'>, reduced: boolean, ...properties: Animatable[]) {
  return {
    transitionProperty: properties,
    transitionDuration: properties.map((property) => (reduced && property === 'transform' ? 0 : preset.duration)),
    transitionTimingFunction: preset.css,
  } as const
}
