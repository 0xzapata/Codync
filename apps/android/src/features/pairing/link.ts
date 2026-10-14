// Which strings count as a pairing link. The parsing itself (and its error messages) is @core/pairing-link.

/** A scanned QR is accepted only when it starts with the app's own scheme, like iOS `QRScanner`; anything else is ignored silently. */
export function isScannedCode(text: string, scheme: string): boolean {
  return text.startsWith(`${scheme}://`)
}

/** An incoming deep link that is a pairing link: `<scheme>://pair?...` (host `pair`, any case, no other host). */
export function isPairLink(url: string, scheme: string): boolean {
  return new RegExp(`^${scheme}://pair(?:[/?#]|$)`, 'i').test(url.trim())
}
