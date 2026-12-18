import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.bangor.inventory',
  appName: 'AYODONG',
  webDir: 'public',
  server: {
    // Loads the live WMS so the Android app looks identical to the website.
    url: 'https://ayodong-app.vercel.app',
    cleartext: false,
    // Jangan biarkan navigasi/redirect domain app terbuka di browser eksternal.
    allowNavigation: [
      'ayodong-app.vercel.app',
      'inventory-control-sigma.vercel.app',
    ],
  },
  android: {
    // Deep purple matching the web theme (--background oklch(0.16 0.035 285)).
    backgroundColor: '#221631',
  },
};

export default config;
