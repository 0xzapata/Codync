'worklet'
// SVG path-data helpers shared by the orb and the avatar. A worklet file: they run on the UI thread.

const n = (v: number) => v.toFixed(2)

/** A circle as path data (two arcs), so many dots of one opacity share one <Path>. */
export function circlePath(cx: number, cy: number, r: number) {
  return `M${n(cx - r)} ${n(cy)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0`
}

export function linePath(x1: number, y1: number, x2: number, y2: number) {
  return `M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}`
}

/** The opacity step (0...steps-1) nearest `value` (0...1), or -1 when the step would be invisible. */
export function level(value: number, steps: number) {
  const k = Math.round(value * steps) - 1
  return value * steps < 0.5 ? -1 : Math.min(steps - 1, k)
}

/** The opacity that step `k` stands for. */
export function levelOpacity(k: number, steps: number) {
  return (k + 1) / steps
}
