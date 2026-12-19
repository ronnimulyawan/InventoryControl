'use client';

import { useEffect, useRef } from 'react';

type BackHandler = () => boolean;

const handlerStack: BackHandler[] = [];

/**
 * Daftarkan aksi tutup overlay/menu ketika tombol back Android ditekan.
 * Handler terakhir yang aktif akan dijalankan lebih dulu.
 */
export function useAndroidBack(active: boolean, onBack: () => void) {
  const cbRef = useRef(onBack);
  cbRef.current = onBack;

  useEffect(() => {
    if (!active) return;
    const handler: BackHandler = () => {
      cbRef.current();
      return true;
    };
    handlerStack.push(handler);
    return () => {
      const idx = handlerStack.lastIndexOf(handler);
      if (idx >= 0) handlerStack.splice(idx, 1);
    };
  }, [active]);
}

export function runRegisteredBackHandlers(): boolean {
  for (let i = handlerStack.length - 1; i >= 0; i--) {
    try {
      if (handlerStack[i]()) return true;
    } catch {
      // lanjut ke handler berikutnya
    }
  }
  return false;
}

/** Cek apakah ada Radix overlay (Dialog/Select/Menu/Sheet) yang sedang terbuka. */
export function findOpenRadixOverlay(): Element | null {
  return document.querySelector(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="listbox"][data-state="open"], [role="menu"][data-state="open"], [data-radix-popper-content-wrapper]'
  );
}

export function dispatchEscapeKey(): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const init: any = {
    key: 'Escape',
    code: 'Escape',
    keyCode: 27,
    which: 27,
    bubbles: true,
    cancelable: true,
  };
  document.dispatchEvent(new KeyboardEvent('keydown', init));
}
