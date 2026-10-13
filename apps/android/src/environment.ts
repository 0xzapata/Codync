import Constants from 'expo-constants'

export type Environment = { environment: 'dev' | 'main'; name: string; cloudURL: string; clerkPublishableKey: string }

// app.config.ts writes these into expo.extra; the manifest is a trust boundary, so check its shape once.
function read(extra: Record<string, unknown> | undefined, name: string): Environment {
  const text = (key: string): string => {
    const value = extra?.[key]
    if (typeof value !== 'string' || value === '') throw new Error(`app config extra.${key} is missing`)
    return value
  }
  const environment = text('environment')
  if (environment !== 'dev' && environment !== 'main') throw new Error(`app config extra.environment is "${environment}"`)
  return { environment, name, cloudURL: text('cloudURL'), clerkPublishableKey: text('clerkPublishableKey') }
}

export const environment = read(Constants.expoConfig?.extra, Constants.expoConfig?.name ?? 'Codync')
