import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computerIcon, computerStatusText, connectionText, relativeDay, routeIcon } from './status.ts'

const NOW = new Date(2026, 9, 14, 15, 30) // Wednesday 14 October 2026, local time
const mismatch = { kind: 'updateHost', version: '2.10.0', minimum: '2.16.0' } as const

test('every connection kind has its words', () => {
  assert.equal(connectionText({ kind: 'online' }, null), 'Online')
  assert.equal(connectionText({ kind: 'online' }, mismatch), 'Needs update')
  assert.equal(connectionText({ kind: 'connecting' }, null), 'Connecting…')
  assert.equal(connectionText({ kind: 'computerOffline', lastSeen: null }, null), 'Offline')
  assert.equal(connectionText({ kind: 'offline', message: 'x' }, null), "Can't reach")
  assert.equal(connectionText({ kind: 'unauthorized', message: 'Removed from this computer.' }, null), 'Removed from this computer.')
  assert.equal(connectionText({ kind: 'unpaired' }, null), 'Not paired')
})

test('a mismatch only changes the words of an online computer', () => {
  for (const connection of [{ kind: 'connecting' }, { kind: 'offline', message: '' }, { kind: 'unpaired' }] as const) {
    assert.equal(connectionText(connection, mismatch), connectionText(connection, null))
  }
})

test('offline shows when the computer was last seen', () => {
  const yesterday = new Date(2026, 9, 13, 9, 0).getTime()
  assert.equal(connectionText({ kind: 'computerOffline', lastSeen: yesterday }, null, NOW), 'Offline · seen Yesterday')
  const earlier = new Date(2026, 9, 14, 8, 5)
  assert.equal(connectionText({ kind: 'computerOffline', lastSeen: earlier.getTime() }, null, NOW), `Offline · seen ${relativeDay(earlier, NOW)}`)
})

test('relativeDay: time today, Yesterday, weekday within six days, then month and day', () => {
  assert.equal(relativeDay(new Date(2026, 9, 14, 8, 5), NOW), new Date(2026, 9, 14, 8, 5).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }))
  assert.equal(relativeDay(new Date(2026, 9, 13, 23, 59), NOW), 'Yesterday')
  assert.equal(relativeDay(new Date(2026, 9, 11, 12, 0), NOW), new Date(2026, 9, 11).toLocaleDateString(undefined, { weekday: 'long' }))
  assert.equal(relativeDay(new Date(2026, 8, 16, 12, 0), NOW), new Date(2026, 8, 16).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))
})

test('a stale computer says it is an older copy, except one that turned this phone away', () => {
  assert.equal(computerStatusText({ kind: 'computerOffline', lastSeen: null }, null, true), 'Older copy of this computer · Offline')
  assert.equal(computerStatusText({ kind: 'offline', message: '' }, null, true), "Older copy of this computer · Can't reach")
  assert.equal(computerStatusText({ kind: 'unauthorized', message: 'No access.' }, null, true), 'No access.')
  assert.equal(computerStatusText({ kind: 'online' }, null, false), 'Online')
})

test('route and computer icons', () => {
  assert.equal(routeIcon('direct')?.icon, 'wifi')
  assert.equal(routeIcon('relay')?.icon, 'cloud')
  assert.equal(routeIcon('loopback'), null)
  assert.equal(routeIcon(null), null)
  assert.equal(computerIcon('laptop', 'macos'), 'laptopcomputer')
  assert.equal(computerIcon('linux', 'linux'), 'terminal')
  assert.equal(computerIcon(undefined, 'linux'), 'terminal')
  assert.equal(computerIcon('macmini', 'macos'), 'desktopcomputer')
  assert.equal(computerIcon(undefined, undefined), 'desktopcomputer')
})
