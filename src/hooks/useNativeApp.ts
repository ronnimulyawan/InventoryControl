'use client';

import { useState, useEffect } from 'react';

/**
 * Deteksi aplikasi native Android (Capacitor WebView).
 * Ditandai dari user-agent "BangorInventory" yang dipasang MainActivity,
 * atau bridge Capacitor dengan platform selain web.
 */
export function detectNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const ua = navigator.userAgent || '';
    if (/BangorInventory/.test(ua)) return true;
    const cap = (window as any).Capacitor;
    if (cap && typeof cap.getPlatform === 'function' && cap.getPlatform() !== 'web') return true;
  } catch {
    // abaikan — dianggap mode web biasa
  }
  return false;
}

export function useNativeApp(): boolean {
  const [isNative, setIsNative] = useState(false);

  useEffect(() => {
    if (detectNativeApp()) {
      setIsNative(true);
      document.documentElement.classList.add('native-app');
    }
  }, []);

  return isNative;
}
