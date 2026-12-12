import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.bangor.inventory',
  appName: 'Inventory Control',
  webDir: 'public',
  server: {
    // Loads the live WMS so the Android app looks identical to the website.
    url: 'https://inventory-control-sigma.vercel.app',
    cleartext: false,
  },
  android: {
    // Deep purple matching the web theme (--background oklch(0.16 0.035 285)).
    backgroundColor: '#221631',
  },
};

export default config;
