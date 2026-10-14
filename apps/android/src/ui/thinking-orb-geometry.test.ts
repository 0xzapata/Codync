import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ORB_DOT_LEVELS, ORB_LINE_LEVELS, orbFrame, orbPaths, type OrbState } from './thinking-orb-geometry.ts'

// [state, size, time, dots, lines, sum of dot x]: what the desktop ThinkingOrb.tsx `orbFrame` returns
// for the same arguments (captured from that function, unmodified, with `node --experimental-strip-types`).
const DESKTOP: [OrbState, number, number, number, number, number][] = [
  ['working', 16, 0.6, 39, 0, 312],
  ['working', 64, 0.6, 516, 0, 16512],
  ['searching', 16, 0.6, 54, 0, 432],
  ['searching', 64, 0.6, 204, 0, 6528],
  ['listening', 16, 0.6, 42, 0, 336],
  ['listening', 64, 0.6, 134, 0, 4288],
  ['connecting', 16, 0.6, 9, 0, 79.4516],
  ['connecting', 64, 0.6, 48, 81, 1638.327],
  ['shaping', 16, 0.6, 18, 0, 144],
  ['shaping', 64, 0.6, 24, 0, 768],
]

test('orbFrame matches the desktop port for every state and both preset sizes', () => {
  for (const [state, size, time, dots, lines, sumX] of DESKTOP) {
    const frame = orbFrame(state, size, time)
    assert.equal(frame.dots.length, dots, `${state}@${size} dots`)
    assert.equal(frame.lines.length, lines, `${state}@${size} lines`)
    assert.ok(Math.abs(frame.dots.reduce((sum, d) => sum + d.x, 0) - sumX) < 1e-3, `${state}@${size} x`)
  }
})

test('orbPaths returns one string per opacity step and draws something in every state', () => {
  for (const [state, size, time] of DESKTOP) {
    const paths = orbPaths(state, size, time)
    assert.equal(paths.length, ORB_DOT_LEVELS + ORB_LINE_LEVELS)
    assert.ok(paths.some((d) => d.startsWith('M')), `${state}@${size} is blank`)
  }
})
