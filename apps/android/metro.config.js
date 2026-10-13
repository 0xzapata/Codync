const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)
const shared = path.resolve(__dirname, '../shared')

// `@core/<file>` is apps/shared/core/<file>, the TypeScript core shared with the desktop app.
config.watchFolders = [...(config.watchFolders ?? []), shared]
config.resolver.extraNodeModules = { ...config.resolver.extraNodeModules, '@core': path.join(shared, 'core') }

module.exports = config
