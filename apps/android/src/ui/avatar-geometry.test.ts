import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AVATAR_INK_LEVELS, AVATAR_TINT_LEVELS, avatarDots, avatarPaths, characterContours, characterPathData } from './avatar-geometry.ts'
import { AVATAR_SHAPES } from './palette.ts'

test('every avatar shape has non-empty path data and dots inside its box', () => {
  for (const shape of AVATAR_SHAPES) {
    assert.match(characterPathData(shape, 40, 40), /^M[\d.\-L ]+Z/, shape)
    const { contours } = characterContours(shape, 40, 40)
    // The wedge (1.04) and the teardrop's round belly (0.62 + 0.44) reach past the box by design; the dot grid clips them.
    for (const [x, y] of contours.flat()) assert.ok(x >= -0.01 && x <= 40.01 && y >= -0.01 && y <= 42.5, `${shape} point ${x},${y}`)
    const dots = avatarDots(shape, 40)
    assert.ok(dots.length > 20 && dots.length < 169, `${shape} has ${dots.length} dots`)
    assert.ok(dots.every((d) => d.x > 0 && d.x < 40 && d.y > 0 && d.y < 40))
  }
})

test('the eyes are hollow, and a still frame never blinks', () => {
  const dots = avatarDots('squircle', 40)
  const open = avatarPaths(dots, 40, 'idle', 0, true)
  assert.equal(open.length, AVATAR_INK_LEVELS + AVATAR_TINT_LEVELS)
  // Ink paths only (the first AVATAR_INK_LEVELS): the tint paths repeat the lit dots.
  const circles = (paths: string[]) => paths.slice(0, AVATAR_INK_LEVELS).join('').split('M').length - 1
  // 13 columns: the eyes are columns 4 and 8 over rows 4 to 6, six hollow dots in a full grid.
  assert.ok(circles(open) <= dots.length - 6)
  // A moving frame at t = 0 sits at the start of the blink window, a still one never closes the eyes.
  assert.ok(circles(avatarPaths(dots, 40, 'idle', 0, false)) >= circles(open))
})
