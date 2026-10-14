'worklet'
// The eight Grok Bot silhouettes and the dotted, lit-ball shading drawn inside them. Ported from the
// desktop Avatar.tsx (`characterPath`, `grid`, `drawCharacter`) without canvas: silhouettes are flattened
// to polylines, so the dot grid is found by point-in-polygon and the outline is plain SVG path data.
// A worklet file: AvatarDots calls `avatarPaths` on the UI thread; `node --test` runs it as plain TypeScript.
import { circlePath, level } from './svg-path.ts'

type P2 = [number, number]
export type AvatarMoodName = 'idle' | 'working' | 'needsInput'
export interface AvatarDot { row: number; col: number; x: number; y: number }

const TAU = Math.PI * 2

function arc(cx: number, cy: number, rx: number, ry: number, from: number, to: number, steps: number): P2[] {
  const out: P2[] = []
  for (let i = 0; i <= steps; i++) {
    const a = from + ((to - from) * i) / steps
    out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry])
  }
  return out
}

const ellipse = (cx: number, cy: number, rx: number, ry: number): P2[] => arc(cx, cy, rx, ry, 0, TAU, 48)

function roundRect(x: number, y: number, w: number, h: number, radius: number): P2[] {
  const r = Math.min(radius, w / 2, h / 2)
  return [
    ...arc(x + w - r, y + r, r, r, -Math.PI / 2, 0, 12),
    ...arc(x + w - r, y + h - r, r, r, 0, Math.PI / 2, 12),
    ...arc(x + r, y + h - r, r, r, Math.PI / 2, Math.PI, 12),
    ...arc(x + r, y + r, r, r, Math.PI, Math.PI * 1.5, 12),
  ]
}

function quad(p0: P2, c: P2, p1: P2, steps: number): P2[] {
  const out: P2[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t
    out.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]])
  }
  return out
}

function cubic(p0: P2, c1: P2, c2: P2, p1: P2, steps: number): P2[] {
  const out: P2[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p1[0],
      u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p1[1],
    ])
  }
  return out
}

/** A silhouette in a w x h box: closed polylines (their union is the shape) and the stroke width that thickens them. */
export function characterContours(kind: string, w: number, h: number): { contours: P2[][]; stroke: number } {
  switch (kind) {
    case 'pebble':
      return { contours: [ellipse(w / 2, h / 2, w / 2, h * 0.4)], stroke: 0 }
    case 'squircle':
      return { contours: [roundRect(w * 0.04, h * 0.04, w * 0.92, h * 0.92, w * 0.3)], stroke: 0 }
    case 'tablet':
      return { contours: [roundRect(w * 0.14, 0, w * 0.72, h, w * 0.22)], stroke: 0 }
    case 'wedge':
      return {
        contours: [[
          ...quad([w * 0.5, h * 0.04], [w * 0.9, h * 0.4], [w * 0.98, h * 0.86], 16),
          ...quad([w * 0.98, h * 0.86], [w * 0.5, h * 1.04], [w * 0.02, h * 0.86], 16),
          ...quad([w * 0.02, h * 0.86], [w * 0.1, h * 0.4], [w * 0.5, h * 0.04], 16),
        ]],
        stroke: 0,
      }
    case 'hex': {
      const points: P2[] = []
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 2
        points.push([w / 2 + Math.cos(a) * w * 0.49, h / 2 + Math.sin(a) * h * 0.49])
      }
      return { contours: [points], stroke: w * 0.08 }
    }
    case 'cloud':
      return {
        contours: [
          ellipse(w * 0.275, h * 0.575, w * 0.275, h * 0.275),
          ellipse(w * 0.725, h * 0.575, w * 0.275, h * 0.275),
          ellipse(w * 0.5, h * 0.4, w * 0.32, h * 0.32),
          roundRect(w * 0.1, h * 0.5, w * 0.8, h * 0.35, w * 0.15),
        ],
        stroke: 0,
      }
    case 'teardrop':
      return {
        contours: [[
          ...cubic([w * 0.5, 0], [w * 0.62, h * 0.2], [w * 0.94, h * 0.38], [w * 0.94, h * 0.62], 24),
          ...arc(w * 0.5, h * 0.62, w * 0.44, w * 0.44, 0, Math.PI, 24),
          ...cubic([w * 0.06, h * 0.62], [w * 0.06, h * 0.38], [w * 0.38, h * 0.2], [w * 0.5, 0], 24),
        ]],
        stroke: 0,
      }
    default: {
      // blob
      const points: P2[] = []
      for (let i = 0; i < 64; i++) {
        const a = (i / 64) * TAU
        const rr = 0.46 + 0.035 * Math.sin(a * 3 + 0.6)
        points.push([w / 2 + Math.cos(a) * w * rr, h / 2 + Math.sin(a) * h * rr])
      }
      return { contours: [points], stroke: 0 }
    }
  }
}

/** The silhouette as SVG path data (one closed subpath per contour). */
export function characterPathData(kind: string, w: number, h: number): string {
  return characterContours(kind, w, h)
    .contours.map((points) => points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join('') + 'Z')
    .join('')
}

function inside(points: P2[], x: number, y: number): boolean {
  let hit = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i]!, b = points[j]!
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit
  }
  return hit
}

function edgeDistance(points: P2[], x: number, y: number): number {
  let best = Infinity
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!, b = points[(i + 1) % points.length]!
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)))
    best = Math.min(best, Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy)))
  }
  return best
}

/** Dot-grid size: small icons use fewer, larger dots so the gaps and hollow eyes survive. */
export function avatarCells(size: number): number {
  return size < 18 ? 7 : size < 28 ? 9 : 13
}

/** Square-grid dot centers that fall inside the silhouette. */
export function avatarDots(shape: string, size: number): AvatarDot[] {
  const cells = avatarCells(size)
  const { contours, stroke } = characterContours(shape, size, size)
  const step = size / cells
  const dots: AvatarDot[] = []
  for (let row = 0; row < cells; row++) {
    for (let col = 0; col < cells; col++) {
      const x = (col + 0.5) * step, y = (row + 0.5) * step
      const hit = contours.some((c) => inside(c, x, y) || (stroke > 0 && edgeDistance(c, x, y) <= stroke / 2))
      if (hit) dots.push({ row, col, x, y })
    }
  }
  return dots
}

export const AVATAR_INK_LEVELS = 8
export const AVATAR_TINT_LEVELS = 5

/**
 * One frame as SVG path data: `AVATAR_INK_LEVELS` paths in the text color (faintest first), then
 * `AVATAR_TINT_LEVELS` paths in the bot's color. `t` is seconds; `still` freezes the pose (no blink).
 */
export function avatarPaths(dots: AvatarDot[], size: number, mood: AvatarMoodName, t: number, still: boolean): string[] {
  const cells = avatarCells(size)
  const eyeColumns = cells === 7 ? [2, 4] : cells === 9 ? [3, 6] : [4, 8]
  const eyeRowsAll = cells === 13 ? [4, 5, 6] : cells === 9 ? [3, 4] : [2, 3]
  const step = size / cells
  // Glance: whole-cell steps left / center / right, like a small display.
  const glance = mood === 'working' ? Math.round(Math.sin((t * TAU) / 3.2) * 1.4) : 0
  const blinking = !still && (t / 4.7) % 1 < 0.035
  const eyeRows = blinking ? eyeRowsAll.slice(-1) : eyeRowsAll
  const eyeCols = eyeColumns.map((c) => c + glance)
  const half = size / 2
  const yaw = mood === 'working' ? t * 1.4 : -0.7
  const lx = Math.sin(yaw) * 0.8
  const ly = 0.55
  const lz = Math.cos(yaw) * 0.5 + 0.6 // never fully behind
  const ll = Math.hypot(lx, ly, lz)
  const out: string[] = []
  for (let i = 0; i < AVATAR_INK_LEVELS + AVATAR_TINT_LEVELS; i++) out.push('')
  for (let i = 0; i < dots.length; i++) {
    const d = dots[i]!
    if (eyeCols.includes(d.col) && eyeRows.includes(d.row)) continue
    const u = (d.x - half) / half
    const v = (half - d.y) / half
    const z = Math.sqrt(Math.max(0.2, 1 - u * u - v * v))
    const nl = Math.hypot(u, v, z)
    let shade = 0.3 + 0.7 * Math.max(0, (u * lx + v * ly + z * lz) / (nl * ll))
    if (mood === 'needsInput') {
      const ripple = 0.5 + 0.5 * Math.sin(Math.hypot(u, v) * 9 - t * 5)
      shade *= 0.6 + 0.4 * ripple
    }
    const radius = step * 0.42 * (0.55 + 0.45 * shade)
    const ink = cells < 13 ? 0.4 + 0.4 * shade : 0.2 + 0.4 * Math.min(1, shade / 0.7)
    const inkLevel = level(ink, AVATAR_INK_LEVELS)
    if (inkLevel >= 0) out[inkLevel] += circlePath(d.x, d.y, radius)
    if (shade > 0.6) {
      const tintLevel = level((shade - 0.6) / 0.4, AVATAR_TINT_LEVELS)
      if (tintLevel >= 0) out[AVATAR_INK_LEVELS + tintLevel] += circlePath(d.x, d.y, radius)
    }
  }
  return out
}
