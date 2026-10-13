import { getRandomValues, randomUUID } from 'expo-crypto'

// Hermes may lack these: the channel crypto (@noble/*) needs getRandomValues, the shared core needs randomUUID.
// ponytail: expo-crypto's getRandomValues takes integer typed arrays only (no DataView); widen if a caller needs it.
const crypto = (globalThis.crypto ??= {} as Crypto)
crypto.getRandomValues ??= getRandomValues as Crypto['getRandomValues']
crypto.randomUUID ??= randomUUID as Crypto['randomUUID']
