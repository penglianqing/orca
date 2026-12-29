// Self-use iPad release configuration (local/ipad-selfuse-release):
// Free Apple Personal Team accounts do not support APNs (`aps-environment`) or remote-notification
// background mode, so disable remote notifications and sanitize entitlements/Info.plist via plugin.
module.exports = ({ config }) => ({
  ...config,
  // `expo run` installs a dev-client build cached for the current native fingerprint instead of
  // rebuilding; scripts/native-client.mjs populates the cache.
  buildCacheProvider: { plugin: './scripts/native-build-cache.cjs' },
  ios: {
    ...config.ios,
    entitlements: {}
  },
  plugins: [
    ...(config.plugins ?? []).map((plugin) =>
      plugin === 'expo-notifications'
        ? [
            'expo-notifications',
            {
              enableRemoteNotifications: false,
              enableBackgroundRemoteNotifications: false,
              icon: './assets/notification-icon.png'
            }
          ]
        : plugin
    ),
    './plugins/ios-selfuse-release.js'
  ]
})
