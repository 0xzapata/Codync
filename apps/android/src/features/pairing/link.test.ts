import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isPairLink, isScannedCode } from './link.ts'

test('a scanned code needs the app scheme and ://', () => {
  assert.ok(isScannedCode('codync-dev://pair?v=3&id=x', 'codync-dev'))
  assert.ok(!isScannedCode('codync://pair?v=3', 'codync-dev'), 'the main app code is not for the dev app')
  assert.ok(!isScannedCode('https://example.com/?codync-dev://', 'codync-dev'))
  assert.ok(!isScannedCode('codync-dev:pair', 'codync-dev'))
  assert.ok(!isScannedCode(' codync-dev://pair', 'codync-dev'))
})

test('only the pair host is a pairing deep link', () => {
  assert.ok(isPairLink('codync://pair?v=3', 'codync'))
  assert.ok(isPairLink('CODYNC://Pair/?v=3', 'codync'))
  assert.ok(isPairLink(' codync://pair ', 'codync'))
  assert.ok(!isPairLink('codync://pairing?v=3', 'codync'))
  assert.ok(!isPairLink('codync://bot/1', 'codync'))
  assert.ok(!isPairLink('codync-dev://pair?v=3', 'codync'))
})
