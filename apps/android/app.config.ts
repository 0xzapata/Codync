import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ExpoConfig } from 'expo/config'
import { withAndroidManifest, type ConfigPlugin } from 'expo/config-plugins'
import { ENVIRONMENTS, parseEnv, versionCode } from './app-environment.ts'

const env = parseEnv(process.env.CODYNC_ENV)
const { name, androidPackage, scheme } = ENVIRONMENTS[env]

// Same plist keys and regex as apps/desktop/tools/account-config.mjs.
const plist = readFileSync(join(__dirname, '../shared/Config', `${env}.plist`), 'utf8')
const plistValue = (key: string): string => {
  const value = new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plist)?.[1]
  if (!value) throw new Error(`apps/shared/Config/${env}.plist has no ${key}`)
  return value
}

// One regex, so the Android version string always equals the iOS one.
const version = /^\s*MARKETING_VERSION:\s*(\S+)/m.exec(readFileSync(join(__dirname, '../project.yml'), 'utf8'))?.[1]
if (!version) throw new Error('apps/project.yml has no MARKETING_VERSION')

// The direct path to a computer is `ws://<LAN or Tailscale address>:19222/channel`: plain text on the wire, but every frame is
// end-to-end encrypted (docs/reference/remote-relay.md). Android 9+ refuses cleartext sockets unless the manifest allows them.
const allowDirectChannel: ConfigPlugin = (c) =>
  withAndroidManifest(c, (m) => {
    const app = m.modResults.manifest.application?.[0]
    if (app) app.$['android:usesCleartextTraffic'] = 'true'
    return m
  })

const config: ExpoConfig = {
  name,
  slug: 'codync',
  scheme,
  version,
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  android: {
    package: androidPackage,
    versionCode: versionCode(version),
    adaptiveIcon: {
      backgroundColor: '#E6F4FE',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-sqlite',
    'expo-system-ui',
    './plugins/release-signing.js',
    ['expo-camera', { cameraPermission: 'Codync uses the camera to scan the pairing code that your computer shows.', recordAudioAndroid: false }],
  ],
  experiments: { typedRoutes: true },
  extra: { environment: env, cloudURL: plistValue('cloudURL'), clerkPublishableKey: plistValue('clerkPublishableKey') },
}

export default allowDirectChannel(config)
