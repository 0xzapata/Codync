import type { AndroidSymbol } from 'expo-symbols'

/**
 * Icons by the SF Symbol name the iOS code uses (so a port copies names unchanged), each with the
 * Material Symbols name that `expo-symbols` draws on Android. Material Symbols have no weight or fill
 * choice here: `stop.fill` is the plain `stop` square.
 */
export const ICONS = {
  plus: { material: 'add' },
  xmark: { material: 'close' },
  'chevron.left': { material: 'chevron_left' },
  'chevron.right': { material: 'chevron_right' },
  'chevron.down': { material: 'keyboard_arrow_down' },
  ellipsis: { material: 'more_horiz' },
  'qrcode.viewfinder': { material: 'qr_code_scanner' },
  link: { material: 'link' },
  laptopcomputer: { material: 'laptop_mac' },
  desktopcomputer: { material: 'desktop_windows' },
  iphone: { material: 'smartphone' },
  'arrow.clockwise': { material: 'refresh' },
  gear: { material: 'settings' },
  gearshape: { material: 'settings' },
  trash: { material: 'delete' },
  checkmark: { material: 'check' },
  'exclamationmark.triangle': { material: 'warning' },
  paperplane: { material: 'send' },
  'arrow.up': { material: 'arrow_upward' },
  'stop.fill': { material: 'stop' },
  waveform: { material: 'graphic_eq' },
  paperclip: { material: 'attach_file' },
  'doc.on.doc': { material: 'content_copy' },
  'person.crop.circle': { material: 'account_circle' },
  'bubble.left.and.bubble.right': { material: 'forum' },
} as const satisfies Record<string, { material: AndroidSymbol }>

export type IconName = keyof typeof ICONS
