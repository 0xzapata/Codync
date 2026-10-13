import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ENVIRONMENTS, parseEnv } from '../app-environment.ts'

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
