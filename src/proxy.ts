import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // (Redirect khusus aplikasi & role Purchasing dilakukan setelah token
  // dibaca di bawah — lihat blok "role === 'purchasing'".)

  // Public paths that do not require authentication
  const isStaticAsset = /\.(?:svg|png|jpe?g|gif|webp|ico|css|js|txt|xml|webmanifest)$/i.test(pathname);
  const isPublic = pathname === '/login' || 
                    pathname.startsWith('/api/auth') || 
                    pathname.startsWith('/api/health') ||
                    pathname.startsWith('/api/rack/scan') ||
                    pathname.startsWith('/api/inbound/scan') ||
                    pathname.startsWith('/api/sku') ||
                    pathname.startsWith('/api/migrate') ||
                    pathname.startsWith('/inbound/scan') ||
                    pathname.startsWith('/_next') || 
                    isStaticAsset ||
                    pathname === '/favicon.ico';

  // Super Admin only paths (require auth + super-admin role)
  const isSuperAdminOnly = pathname.startsWith('/users') || 
                           pathname.startsWith('/api/users');

  if (isPublic) {
    return NextResponse.next();
  }

  // Check auth token. NextAuth v5 defaults to a secure-prefixed cookie in
  // production: `__Secure-authjs.session-token`.
  const isProduction =
    process.env.NODE_ENV === 'production' && process.env.AYODONG_ALLOW_HTTP !== '1';
  const token = await getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET,
    secureCookie: isProduction,
    cookieName: isProduction ? '__Secure-authjs.session-token' : 'authjs.session-token',
  });

  // Not logged in -> for API routes return 401 JSON (so the client can react),
  // for pages redirect to login.
  if (!token) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: 'Unauthorized', message: 'Sesi berakhir. Silakan login kembali.' },
        { status: 401 }
      );
    }
    const url = new URL('/login', request.url);
    url.searchParams.set('callbackUrl', pathname);
    return NextResponse.redirect(url);
  }

  const role = token.role as string;
  const isNativeApp = /BangorInventory/.test(request.headers.get('user-agent') || '');

  // Role Purchasing: hanya boleh membuka modul Purchasing.
  if (role === 'purchasing') {
    if (pathname === '/') {
      return NextResponse.redirect(new URL('/purchasing', request.url));
    }
    const allowed =
      pathname.startsWith('/purchasing') ||
      pathname.startsWith('/api/purchasing') ||
      pathname.startsWith('/api/profile') ||
      pathname.startsWith('/api/auth');
    if (!allowed) {
      if (pathname.startsWith('/api/')) {
        return NextResponse.json(
          { error: 'Forbidden: akun Purchasing hanya dapat membuka modul Purchasing' },
          { status: 403 }
        );
      }
      return NextResponse.redirect(new URL('/purchasing', request.url));
    }
    return NextResponse.next();
  }

  // Role Outlet: hanya Order Outlet (+ profilnya sendiri).
  if (role === 'outlet') {
    if (pathname === '/') {
      return NextResponse.redirect(new URL('/order-outlet', request.url));
    }
    const allowed =
      pathname.startsWith('/order-outlet') ||
      pathname.startsWith('/api/order-outlet') ||
      pathname.startsWith('/api/profile') ||
      pathname.startsWith('/api/auth');
    if (!allowed) {
      if (pathname.startsWith('/api/')) {
        return NextResponse.json(
          { error: 'Forbidden: akun Outlet hanya dapat membuka Order Outlet' },
          { status: 403 }
        );
      }
      return NextResponse.redirect(new URL('/order-outlet', request.url));
    }
    return NextResponse.next();
  }

  // Role Picker: picking list, packing list, dan inventory (lihat).
  if (role === 'picker') {
    if (pathname === '/' && isNativeApp) {
      return NextResponse.redirect(new URL('/outbound/picking', request.url));
    }
    if (pathname.startsWith('/outbound/request-order') || pathname.startsWith('/outbound/log')) {
      if (pathname.startsWith('/api/')) {
        return NextResponse.json(
          { error: 'Forbidden: akun Picker tidak memiliki akses ke menu ini' },
          { status: 403 }
        );
      }
      return NextResponse.redirect(new URL('/outbound/picking', request.url));
    }
    const allowed =
      pathname === '/' ||
      pathname.startsWith('/outbound') ||
      pathname.startsWith('/packing-list') ||
      pathname.startsWith('/inventory') ||
      pathname.startsWith('/qty-stock-actual') ||
      pathname.startsWith('/opname') ||
      pathname.startsWith('/inbound') ||
      pathname.startsWith('/api/outbound') ||
      pathname.startsWith('/api/packing') ||
      pathname.startsWith('/api/inventory') ||
      pathname.startsWith('/api/inbound') ||
      pathname.startsWith('/api/rack-settings') ||
      pathname.startsWith('/api/stock-opname') ||
      pathname.startsWith('/api/profile') ||
      pathname.startsWith('/api/auth');
    if (!allowed) {
      if (pathname.startsWith('/api/')) {
        return NextResponse.json(
          { error: 'Forbidden: akun Picker hanya dapat membuka Picking & Packing List' },
          { status: 403 }
        );
      }
      return NextResponse.redirect(new URL('/outbound', request.url));
    }
    return NextResponse.next();
  }

  // Order Outlet hanya untuk Outlet & Super Admin.
  if (pathname.startsWith('/order-outlet') && role !== 'super-admin') {
    return NextResponse.redirect(new URL('/', request.url));
  }
  // Role operasional gudang baru (akses Inbound, Staging, Opname, Outbound,
  // Picking List Generator, Picking, Request Order, Inventory).
  const WAREHOUSE_ADMIN_ROLE_LIST = [
    'super-admin',
    'manager',
    'admin-warehouse',
    'admin-logistic',
    'leader-stockkeeper',
    'leader-inbound', 'inbound',
    'telesales-admin',
  ];
  const STOCKKEEPER_ROLE_LIST = ['operator', 'packing-checker'];

  // Request Order: admin gudang.
  if (
    (pathname.startsWith('/request-order') || pathname.startsWith('/outbound/request-order')) &&
    ![...WAREHOUSE_ADMIN_ROLE_LIST, ...STOCKKEEPER_ROLE_LIST].includes(role)
  ) {
    return NextResponse.redirect(new URL('/', request.url));
  }
  // Packing List: picker & tim gudang.
  if (
    (pathname.startsWith('/packing-list') || pathname.startsWith('/outbound/packing')) &&
    !['super-admin', 'manager', 'admin-warehouse', 'picker', ...WAREHOUSE_ADMIN_ROLE_LIST, ...STOCKKEEPER_ROLE_LIST].includes(role)
  ) {
    return NextResponse.redirect(new URL('/', request.url));
  }
  // Log Outbound Activity: tim gudang.
  if (
    pathname.startsWith('/outbound/log') &&
    ![...WAREHOUSE_ADMIN_ROLE_LIST, ...STOCKKEEPER_ROLE_LIST].includes(role)
  ) {
    return NextResponse.redirect(new URL('/', request.url));
  }

  // Modul Purchasing hanya untuk Super Admin & Purchasing.
  if (pathname.startsWith('/purchasing') && role !== 'super-admin' && role !== 'purchasing') {
    return NextResponse.redirect(new URL('/', request.url));
  }
  if (
    pathname.startsWith('/api/purchasing') &&
    role !== 'super-admin' &&
    role !== 'purchasing'
  ) {
    return NextResponse.json(
      { error: 'Forbidden: hanya Super Admin dan Purchasing yang dapat membuka modul ini' },
      { status: 403 }
    );
  }


  // Aplikasi Android (selain Purchasing): Dashboard tidak ditampilkan —
  // halaman utama langsung ke halaman operasional sesuai role.
  if (pathname === '/' && isNativeApp) {
    if (role === 'leader-inbound' || role === 'inbound') {
      return NextResponse.redirect(new URL('/inbound', request.url));
    }
    return NextResponse.redirect(new URL('/inbound/staging', request.url));
  }

  // Super Admin only paths
  if (isSuperAdminOnly) {
    if (role !== 'super-admin') {
      return NextResponse.redirect(new URL('/', request.url));
    }
    return NextResponse.next();
  }

  // Protect Inbound page: hanya role yang berwenang mencatat inbound.
  // Scan & Staging Inbound tidak dibatasi di sini.
  if (pathname.startsWith('/inbound') && !pathname.startsWith('/inbound/scan') && !pathname.startsWith('/inbound/staging')) {
    const inboundAllowed = [...WAREHOUSE_ADMIN_ROLE_LIST, ...STOCKKEEPER_ROLE_LIST, 'picker'];
    if (!inboundAllowed.includes(role)) {
      return NextResponse.redirect(new URL('/', request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
};
