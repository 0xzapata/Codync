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
