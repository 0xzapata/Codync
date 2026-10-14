// Signs the release APK with a keystore named by four env vars read at Gradle time. All four set: the release
// build type uses them. None set: it keeps the debug key (local builds). Some set: the build fails.
// Appended as a second `android {}` block (Gradle merges them), so running prebuild twice gives the same file.
const { withAppBuildGradle } = require('expo/config-plugins')

const MARKER = '// codync-release-signing'

const GRADLE = `
${MARKER}: CODYNC_ANDROID_KEYSTORE (path), _KEYSTORE_PASSWORD, _KEY_ALIAS, _KEY_PASSWORD
def codyncSigningVars = ['CODYNC_ANDROID_KEYSTORE', 'CODYNC_ANDROID_KEYSTORE_PASSWORD', 'CODYNC_ANDROID_KEY_ALIAS', 'CODYNC_ANDROID_KEY_PASSWORD']
def codyncSigningMissing = codyncSigningVars.findAll { (System.getenv(it) ?: '').isEmpty() }
if (codyncSigningMissing.size() == codyncSigningVars.size()) {
    logger.lifecycle('Codync release signing: none of ' + codyncSigningVars.join(', ') + ' is set, the release build uses the debug key')
} else if (!codyncSigningMissing.isEmpty()) {
    throw new GradleException('Codync release signing needs all of ' + codyncSigningVars.join(', ') + '; missing: ' + codyncSigningMissing.join(', '))
} else {
    android {
        signingConfigs {
            release {
                storeFile file(System.getenv('CODYNC_ANDROID_KEYSTORE'))
                storePassword System.getenv('CODYNC_ANDROID_KEYSTORE_PASSWORD')
                keyAlias System.getenv('CODYNC_ANDROID_KEY_ALIAS')
                keyPassword System.getenv('CODYNC_ANDROID_KEY_PASSWORD')
            }
        }
        buildTypes {
            release {
                signingConfig signingConfigs.release
            }
        }
    }
}
`

module.exports = (config) =>
  withAppBuildGradle(config, (c) => {
    if (c.modResults.language !== 'groovy') throw new Error('release-signing: app/build.gradle is not Groovy')
    if (!c.modResults.contents.includes(MARKER)) c.modResults.contents += GRADLE
    return c
  })
