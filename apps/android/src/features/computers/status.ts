// The words and icons for a paired computer, pure so `node --test` can load them (ComputerStatus.swift, ComputerBadge.swift).

import type { Connection } from '@core/bot-mirror'
import type { VersionMismatch } from '@core/compat'
import type { HostRoute } from '@core/host-client'
import type { IconName } from '../../ui/icons'

/** "3:27 PM", "Yesterday", "Monday" or "Sep 16" (RelativeTime.day on the iPhone, relativeDay on the desktop). */
export function relativeDay(date: Date, now = new Date()): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((day(now) - day(date)) / 86_400_000)
  if (days === 0) return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (days === 1) return 'Yesterday'
  if (now.getTime() - date.getTime() < 6 * 86_400_000) return date.toLocaleDateString(undefined, { weekday: 'long' })
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/** One short line for a computer's connection, used next to its name. */
export function connectionText(connection: Connection, mismatch: VersionMismatch | null, now = new Date()): string {
  switch (connection.kind) {
    case 'online':
      return mismatch ? 'Needs update' : 'Online'
    case 'connecting':
      return 'Connecting…'
    case 'computerOffline':
      return connection.lastSeen ? `Offline · seen ${relativeDay(new Date(connection.lastSeen), now)}` : 'Offline'
    case 'offline':
      return "Can't reach"
    case 'unauthorized':
      return connection.message
    case 'unpaired':
      return 'Not paired'
  }
}

/** A computer's status line; one that is offline while its new identity is around says so. */
export function computerStatusText(connection: Connection, mismatch: VersionMismatch | null, stale: boolean, now = new Date()): string {
  const text = connectionText(connection, mismatch, now)
  return stale && connection.kind !== 'unauthorized' ? `Older copy of this computer · ${text}` : text
}

/** Whether the line is a problem (amber) rather than a plain status. */
export const isOffline = (connection: Connection) => connection.kind === 'computerOffline' || connection.kind === 'offline' || connection.kind === 'unauthorized'

/** How the phone reaches an online computer: a subtle icon, direct Wi-Fi/LAN or the encrypted relay. */
export function routeIcon(route: HostRoute | null): { icon: IconName; label: string } | null {
  switch (route) {
    case 'direct':
      return { icon: 'wifi', label: 'Wi-Fi or Tailscale' }
    case 'relay':
      return { icon: 'cloud', label: 'Through Cloudflare' }
    default:
      return null
  }
}

/** The icon for what the computer is: the host reports `device` (laptop, macmini, linux...) and `os`. */
export function computerIcon(device: string | null | undefined, os: string | null | undefined): IconName {
  if (device === 'laptop') return 'laptopcomputer'
  if (device === 'linux' || (!device && os === 'linux')) return 'terminal'
  return 'desktopcomputer'
}
