// This install's keys for one account context (§3.2): an Ed25519 device key hosts authorize, and an X25519 push key
// that opens notification contents. Seeds live in an injected SecretStore (Android: expo-secure-store).

import { boxKey, deviceHello, random, sign, signKey, signRequest } from './relay-crypto.ts'
import { b64url, unb64url } from './relay-encoding.ts'

export interface SecretStore {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
}

export type DeviceHello = ReturnType<typeof deviceHello>

export interface DeviceIdentity {
  /** Ed25519, b64url: what the host stores as the device's key. */
  publicKey: string
  /** X25519, b64url (§6.7). */
  pushKey: string
  /** A fresh `hello` for the pinned host (new ephemeral key and nonce each call); the seed never leaves this object. */
  hello(hostSignPub: Uint8Array, pair?: boolean): DeviceHello
  sign(bytes: Uint8Array): Uint8Array
  /** The `Codync-Sig` header value (§5). */
  signatureHeader(method: string, authority: string, pathAndQuery: string, body: Uint8Array): string
}

export function deviceIdentity(signSeed: Uint8Array, pushSeed: Uint8Array): DeviceIdentity {
  if (signSeed.length !== 32 || pushSeed.length !== 32) throw new Error('device key seeds must be 32 bytes')
  const key = signKey(signSeed)
  return {
    publicKey: b64url(key.pub),
    pushKey: b64url(boxKey(pushSeed).pub),
    hello: (hostSignPub, pair) => deviceHello(key, hostSignPub, { pair }),
    sign: (bytes) => sign(key, bytes),
    signatureHeader: (method, authority, pathAndQuery, body) => signRequest(key, { method, authority, pathAndQuery, body }),
  }
}

export const DEVICE_KEY = 'codync.device-key'
export const PUSH_KEY = 'codync.push-key'

/** Loads the seeds, creating whichever is missing. A damaged one throws: a new key would silently orphan every pairing. */
export async function loadDeviceIdentity(store: SecretStore): Promise<DeviceIdentity> {
  const seed = async (name: string) => {
    const stored = await store.get(name)
    if (stored === null) {
      const fresh = random(32)
      await store.set(name, b64url(fresh))
      return fresh
    }
    let raw: Uint8Array | null = null
    try {
      raw = unb64url(stored)
    } catch {}
    if (raw?.length !== 32) throw new Error(`stored ${name} is damaged`)
    return raw
  }
  return deviceIdentity(await seed(DEVICE_KEY), await seed(PUSH_KEY))
}
