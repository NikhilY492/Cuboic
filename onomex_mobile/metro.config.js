const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

config.watchFolders = [path.resolve(__dirname, '../packages/shared')];

// Ensure .js files in vendored react-native-vector-icons are resolved
config.resolver.sourceExts.push('cjs', 'mjs');

module.exports = config;
