// The two Codync environments as one table (same split as host/src/environment.rs and apps/shared/Config/{dev,main}.plist).
export type CodyncEnv = 'dev' | 'main'

export const ENVIRONMENTS: Record<CodyncEnv, { name: string; androidPackage: string; scheme: string }> = {
  main: { name: 'Codync', androidPackage: 'com.pokai.codync.android', scheme: 'codync' },
  dev: { name: 'Codync Dev', androidPackage: 'com.pokai.codync.android.dev', scheme: 'codync-dev' },
}

// CODYNC_ENV defaults to dev; any other value than dev or main is a build mistake, so it throws.
export function parseEnv(value: string | undefined): CodyncEnv {
  const env = value ?? 'dev'
  if (env !== 'dev' && env !== 'main') throw new Error(`CODYNC_ENV must be "dev" or "main", got "${env}"`)
  return env
}

// Play-style integer for the APK: 2.16.0 -> 21600. Each part gets two digits, so minor and patch stop at 99.
// It rises with every release (never bump major), which is what lets an APK install over the previous one.
export function versionCode(version: string): number {
  const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number)
  if (!parts) throw new Error(`version must be x.y.z, got "${version}"`)
  const [major, minor, patch] = parts
  if (minor > 99 || patch > 99) throw new Error(`versionCode needs minor and patch of at most 99, got "${version}"`)
  return major * 10000 + minor * 100 + patch
}
