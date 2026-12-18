// Capacitor configuration ready for native Android APK / iOS App packaging
// Usage: cd mobile && pnpm add @capacitor/core @capacitor/cli @capacitor/android && npx cap add android && npx cap sync
const config = {
  appId: 'ai.moss.companion',
  appName: '小V',
  webDir: 'dist',
  server: {
    androidScheme: 'http',
    cleartext: true,
  },
  android: {
    allowMixedContent: true,
    backgroundColor: '#090b10',
  },
};

export default config;
