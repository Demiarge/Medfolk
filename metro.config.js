const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// drizzle migrations
config.resolver.sourceExts.push('sql');

module.exports = config;
