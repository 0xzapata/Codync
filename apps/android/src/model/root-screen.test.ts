import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rootScreen } from './root-screen.ts'

test('a fresh install walks welcome, then pairing, then the app', () => {
  assert.equal(rootScreen({ computers: 0, welcomed: false, completed: false }), 'welcome')
  assert.equal(rootScreen({ computers: 0, welcomed: true, completed: false }), 'pair')
  assert.equal(rootScreen({ computers: 1, welcomed: true, completed: false }), 'main')
})

test('a paired computer or a skipped setup goes straight to the app, welcomed or not', () => {
  assert.equal(rootScreen({ computers: 2, welcomed: false, completed: false }), 'main')
  assert.equal(rootScreen({ computers: 0, welcomed: false, completed: true }), 'main')
  assert.equal(rootScreen({ computers: 0, welcomed: true, completed: true }), 'main')
})
