import '../polyfills'
import Constants from 'expo-constants'
import * as SecureStore from 'expo-secure-store'
import Storage from 'expo-sqlite/kv-store'
import { AppState, Platform } from 'react-native'
import { webSocketFactory, type WebSocketCtor } from '@core/channel-socket'
import type { ClientEnv, FileSink } from '@core/client-env'
import { Observable } from '@core/observable'
import { PairedComputers } from '@core/paired-computers'
import { environment } from '../environment'

const storage: ClientEnv['storage'] = {
  getItem: (key) => Storage.getItemSync(key),
  setItem: (key, value) => Storage.setItemSync(key, value),
}

const unavailable = () => Promise.reject(new Error('Saving files is not available in this version of the Android app yet.'))
// ponytail: downloads arrive in slice codync-j9c.9; until then every save fails with this message. Replace with the real sink then.
const files: FileSink = { begin: unavailable, write: unavailable, finish: unavailable, cancel: () => Promise.resolve() }

const appVersion = Constants.expoConfig?.version ?? ''
if (!appVersion) throw new Error('app config version is missing')

const SCHEME = environment.environment === 'dev' ? 'codync-dev' : 'codync'
const ONBOARDING_KEY = 'onboardingCompleted'

/** What a pairing link opened from outside the app did. */
export type LinkResult = { kind: 'idle' } | { kind: 'pairing' } | { kind: 'failed'; message: string }

export type Notice = { title: string; message: string }

/**
 * The one model of the app process: the paired computers, the onboarding steps (RootView.swift's `welcomed` and
 * persisted `onboardingCompleted`) and the outcome of a pairing deep link. Screens only render it.
 */
class AppModel extends Observable {
  readonly scheme = SCHEME
  readonly paired = new PairedComputers({
    storage,
    secrets: { get: (key) => SecureStore.getItemAsync(key), set: (key, value) => SecureStore.setItemAsync(key, value) },
    // React Native's WebSocket takes headers as a third argument, which the DOM typings do not know.
    socketFactory: webSocketFactory(WebSocket as unknown as WebSocketCtor),
    env: { client: 'android', minHost: '2.16.0', appVersion, storage, files },
    scheme: SCHEME,
    deviceName: (Platform.OS === 'android' && Platform.constants.Model) || 'Android phone',
  })
  /** Past the welcome page; per launch, like the iPhone's `@State`. */
  welcomed = false
  /** Setup was finished once (a computer was paired, or Skip was pressed). It outlives forgetting every computer. */
  completed = readFlag()
  link: LinkResult = { kind: 'idle' }
  private lastLink: string | null = null

  constructor() {
    super()
    this.paired.subscribe(() => {
      if (this.paired.computers.length > 0) this.finishSetup()
    })
    if (this.paired.computers.length > 0) this.finishSetup()
    AppState.addEventListener('change', (state) => this.paired.setActive(state === 'active'))
    void this.paired.start()
  }

  welcome = () => this.set(() => (this.welcomed = true))
  backToWelcome = () => this.set(() => (this.welcomed = false))
  skip = () => this.set(() => this.finishSetup())

  /** The single entry for `<scheme>://pair?...` links (browser, Notes, another app): see src/app/+native-intent.ts. */
  async pairFromLink(url: string) {
    if (url === this.lastLink) return // delivered twice, or tapped again: its one-time code is spent
    this.lastLink = url
    this.set(() => (this.link = { kind: 'pairing' }))
    try {
      await this.paired.pair(url) // success shows as the computer joining the list
      this.set(() => (this.link = { kind: 'idle' }))
    } catch (error) {
      this.lastLink = null
      this.set(() => (this.link = { kind: 'failed', message: error instanceof Error ? error.message : String(error) }))
    }
  }

  /** One dialog for everything worth interrupting for: a link's outcome, or the computers' own error. */
  get notice(): Notice | null {
    if (this.link.kind === 'failed') return { title: "Couldn't pair", message: this.link.message }
    if (this.paired.lastError) return { title: 'Something went wrong', message: this.paired.lastError }
    return null
  }

  dismissNotice = () =>
    this.set(() => {
      if (this.link.kind === 'failed') this.link = { kind: 'idle' }
      this.paired.lastError = null
    })

  private finishSetup() {
    if (this.completed) return
    this.completed = true
    try {
      storage.setItem(ONBOARDING_KEY, '1')
    } catch {} // not persisted: the welcome shows again next launch, nothing is lost
    this.changed()
  }

  private set(change: () => void) {
    change()
    this.changed()
  }
}

function readFlag(): boolean {
  try {
    return storage.getItem(ONBOARDING_KEY) === '1'
  } catch {
    return false
  }
}

export const appModel = new AppModel()
