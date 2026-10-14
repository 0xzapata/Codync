import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ENVIRONMENTS, parseEnv, versionCode } from '../app-environment.ts'

test('dev and main install side by side', () => {
  assert.notEqual(ENVIRONMENTS.dev.androidPackage, ENVIRONMENTS.main.androidPackage)
  assert.notEqual(ENVIRONMENTS.dev.scheme, ENVIRONMENTS.main.scheme)
  assert.notEqual(ENVIRONMENTS.dev.name, ENVIRONMENTS.main.name)
})

test('CODYNC_ENV defaults to dev and rejects unknown values', () => {
  assert.equal(parseEnv(undefined), 'dev')
  assert.equal(parseEnv('main'), 'main')
  assert.throws(() => parseEnv('staging'), /CODYNC_ENV/)
  assert.throws(() => parseEnv(''), /CODYNC_ENV/)
})

test('versionCode is major * 10000 + minor * 100 + patch', () => {
  assert.equal(versionCode('2.16.0'), 21600)
  assert.equal(versionCode('2.16.1'), 21601)
  assert.equal(versionCode('10.0.0'), 100000)
})

test('versionCode rejects a minor or patch over 99', () => {
  assert.equal(versionCode('2.99.99'), 29999)
  assert.throws(() => versionCode('2.100.0'), /at most 99/)
  assert.throws(() => versionCode('2.0.100'), /at most 99/)
})

test('versionCode rejects anything but x.y.z', () => {
  for (const bad of ['2.16', '2.16.0.1', 'v2.16.0', '2.16.0-beta', '', '2.x.0']) assert.throws(() => versionCode(bad), /x\.y\.z/)
})
