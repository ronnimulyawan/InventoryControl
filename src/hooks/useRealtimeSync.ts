'use client';

import { useEffect, useRef } from 'react';

interface UseRealtimeSyncOptions {
  /** Interval polling versi data (ms). Default 3000. */
  intervalMs?: number;
  /** Nonaktifkan sementara bila perlu. */
  enabled?: boolean;
}

type SyncCallback = () => void | boolean | Promise<void | boolean>;

/**
 * Sinkronisasi realtime lintas perangkat (web & aplikasi Android).
 *
 * Cara kerja:
 * 1. Polling ringan `/api/sync/version` (tanpa cache) setiap beberapa detik.
 * 2. Versi naik otomatis lewat trigger database setiap ada INSERT/UPDATE/DELETE.
 * 3. Saat versi berubah → panggil callback untuk memuat ulang data halaman.
 * 4. Juga memeriksa ulang saat aplikasi kembali aktif (focus/visibility/online).
 *
 * Callback boleh mengembalikan `false` bila sedang ada input pengguna yang
 * belum selesai (mis. sedang mengetik di Stock Opname) agar sinkronisasi
 * dicoba lagi pada polling berikutnya tanpa mengganggu ketikan.
 */
export function useRealtimeSync(
  onChange: SyncCallback,
  options: UseRealtimeSyncOptions = {}
) {
  const { intervalMs = 3000, enabled = true } = options;
  const callbackRef = useRef(onChange);
  const lastVersionRef = useRef<string | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    callbackRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    const check = async (initial = false) => {
      if (busyRef.current || cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      busyRef.current = true;
      try {
        const res = await fetch('/api/sync/version', { cache: 'no-store' });
        if (!res.ok) return;
        const json = await res.json().catch(() => null);
        if (!json?.version) return;
        const version = String(json.version);

        if (initial || lastVersionRef.current === null) {
          lastVersionRef.current = version;
          return;
        }
        if (version === lastVersionRef.current) return;

        try {
          const applied = await callbackRef.current();
          if (applied !== false && !cancelled) {
            lastVersionRef.current = version;
          }
        } catch {
          // Biarkan versi lama agar dicoba lagi pada polling berikutnya.
        }
      } catch {
        // Offline / jaringan sementara — abaikan, coba lagi nanti.
      } finally {
        busyRef.current = false;
      }
    };

    check(true);
    const timer = setInterval(() => {
      void check();
    }, Math.max(1000, intervalMs));

    const onVisibleOrFocus = () => {
      if (document.visibilityState === 'visible') void check();
    };
    const onOnline = () => void check();

    document.addEventListener('visibilitychange', onVisibleOrFocus);
    window.addEventListener('focus', onVisibleOrFocus);
    window.addEventListener('online', onOnline);

    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibleOrFocus);
      window.removeEventListener('focus', onVisibleOrFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [enabled, intervalMs]);
}
