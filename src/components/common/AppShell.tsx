'use client';

import { Suspense, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import {
  dispatchEscapeKey,
  findOpenRadixOverlay,
  runRegisteredBackHandlers,
} from '@/hooks/useAndroidBack';
import { NavBar } from '@/components/common/NavBar';
import { SidebarProvider, useSidebar } from '@/components/common/SidebarContext';
import { cn } from '@/lib/utils';

// Layout body: keeps <main> in sync with the sidebar width so no dead gap
// remains when the sidebar is collapsed.
function ShellBody({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isLogin = pathname === '/login';
  const { collapsed } = useSidebar();
  // Stack navigasi internal untuk tombol back Android.
  const navStackRef = useRef<string[]>([]);
  const backInProgressRef = useRef(false);

  useEffect(() => {
    if (!pathname) return;
    if (pathname === '/login') {
      navStackRef.current = [];
      return;
    }
    if (backInProgressRef.current) {
      backInProgressRef.current = false;
      return;
    }
    const stack = navStackRef.current;
    if (stack[stack.length - 1] !== pathname) stack.push(pathname);
  }, [pathname]);

  // Tombol back HP Android (dipanggil dari MainActivity via window.__handleAndroidBack).
  useEffect(() => {
    const handler = () => {
      // 1) Tutup menu / overlay / sheet yang sedang terbuka.
      if (runRegisteredBackHandlers()) return true;
      // 2) Tutup Dialog/Select/Menu Radix yang terbuka (via Escape).
      if (findOpenRadixOverlay()) {
        dispatchEscapeKey();
        return true;
      }
      // 3) Kembali ke halaman sebelumnya di dalam aplikasi.
      if (navStackRef.current.length > 1) {
        navStackRef.current.pop();
        backInProgressRef.current = true;
        window.history.back();
        return true;
      }
      // 4) Tidak ada yang bisa ditutup/dikembalikan -> biarkan aplikasi keluar.
      return false;
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__handleAndroidBack = handler;
    return () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if ((window as any).__handleAndroidBack === handler) delete (window as any).__handleAndroidBack;
    };
  }, [pathname]);

  return (
    <div className="min-h-screen flex w-full">
      {!isLogin && (
        <Suspense fallback={<aside className="fixed inset-y-0 left-0 z-50 w-16 lg:w-64 bg-sidebar border-r border-sidebar-border" />}>
          <NavBar />
        </Suspense>
      )}

      <main
        className={cn(
          'flex-1 flex flex-col min-w-0 transition-all duration-300 ease-in-out',
          !isLogin && (collapsed ? 'lg:ml-16' : 'lg:ml-64')
        )}
      >
        {/* Top spacing for mobile header (termasuk safe-area status bar) */}
        <div className="lg:hidden shrink-0" style={{ height: 'calc(4rem + var(--safe-top))' }} />
        <div
          key={isLogin ? 'login' : pathname}
          className={cn(
            'flex-1 min-w-0 pb-[calc(5rem+var(--safe-bottom))] lg:pb-0',
            !isLogin && 'app-enter'
          )}
        >
          {children}
        </div>
      </main>
    </div>
  );
}

// AppShell provides the overall layout structure with sidebar
export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider>
      <ShellBody>{children}</ShellBody>
    </SidebarProvider>
  );
}
