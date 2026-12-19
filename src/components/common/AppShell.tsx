'use client';

import { Suspense } from 'react';
import { usePathname } from 'next/navigation';
import { NavBar } from '@/components/common/NavBar';
import { SidebarProvider, useSidebar } from '@/components/common/SidebarContext';
import { cn } from '@/lib/utils';

// Layout body: keeps <main> in sync with the sidebar width so no dead gap
// remains when the sidebar is collapsed.
function ShellBody({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isLogin = pathname === '/login';
  const { collapsed } = useSidebar();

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
        <div className="flex-1 min-w-0 pb-[calc(5rem+var(--safe-bottom))] lg:pb-0">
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
