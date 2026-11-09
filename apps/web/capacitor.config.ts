import type { CapacitorConfig } from '@capacitor/cli';

// The iOS and Android apps (docs/APP_STORES.md): the same web app, built into dist/ and copied
// into the native projects (ios/, android/) by `cap sync`.
const config: CapacitorConfig = {
  // The store ID. It can't change once the app is in the App Store or Google Play.
  appId: 'com.sitestreak.app',
  appName: 'Site Streak',
  webDir: 'dist',
  backgroundColor: '#FFF7E8',
};

export default config;
