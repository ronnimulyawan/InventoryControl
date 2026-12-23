'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession, signOut } from 'next-auth/react';
import {
  Package,
  PlusCircle,
  LayoutDashboard,
  LogOut,
  ChevronDown,
  UserCircle2,
  ClipboardCheck,
  QrCode,
  Users,
  Globe,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  ShieldCheck,
  Calculator,
  AlertTriangle,
  BarChart2,
  TrendingUp,
  Package2,
  ClipboardList,
  Settings,
  Shield,
  FileText,
  Search,
  Warehouse,
  Boxes,
  Gavel,
  SlidersHorizontal,
  Settings2,
  Database,
  PackageOpen,
  PackageSearch,
  Target,
  BookOpen,
  Box,
  Camera,
  PackagePlus,
  ShoppingCart,
  PackageCheck,
  Download,
  History,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useState, useRef, useEffect } from 'react';
import { useEntity } from '@/hooks/useEntity';
import { useSidebar } from '@/components/common/SidebarContext';
import { ENTITY_OPTIONS, ENTITY_COLORS } from '@/lib/constants';
import { useNativeApp } from '@/hooks/useNativeApp';
import { useAndroidBack } from '@/hooks/useAndroidBack';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const ROLE_LABELS: Record<string, string> = {
  'super-admin': 'Super Admin',
  manager: 'Manager',
  operator: 'Stockkeeper',
  purchasing: 'Purchasing',
  'admin-warehouse': 'Admin Warehouse',
  picker: 'Picker',
  outlet: 'Outlet',
  'admin-logistic': 'Admin Logistic',
  'leader-stockkeeper': 'Leader Stockkeeper',
  'leader-inbound': 'Leader Inbound',
  inbound: 'Inbound',
  'telesales-admin': 'Telesales Admin',
  'packing-checker': 'Packing & Checker',
};

const ROLE_BADGE: Record<string, string> = {
  'super-admin': 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  manager: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  operator: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  purchasing: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  'admin-warehouse': 'bg-teal-500/20 text-teal-300 border-teal-500/40',
  picker: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
  outlet: 'bg-pink-500/20 text-pink-300 border-pink-500/40',
  'admin-logistic': 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40',
  'leader-stockkeeper': 'bg-lime-500/20 text-lime-300 border-lime-500/40',
  'leader-inbound': 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  inbound: 'bg-blue-500/20 text-blue-300 border-blue-500/40',
  'telesales-admin': 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/40',
  'packing-checker': 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
};

/** Light entity text colors — legible on the navy sidebar. */
const ENTITY_TEXT_LIGHT: Record<string, string> = {
  BBB: 'text-amber-300',
  BBT: 'text-sky-300',
  ALL: 'text-violet-300',
};

// ============================================================================
// NAVIGATION STRUCTURE: Grouped by operational context
// ============================================================================

interface NavItem {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  roles: string[];
  badge?: string; // e.g., "NEW", "URGENT"
  download?: boolean; // tautan unduhan eksternal (buka di tab baru/download)
}

interface NavSection {
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  items: NavItem[];
  collapsedLabel?: string; // Short label for collapsed tooltip context
}

const navSections: NavSection[] = [
  {
    key: 'utama',
    label: 'Utama',
    icon: LayoutDashboard,
    collapsedLabel: 'Utama',
    items: [
      { href: '/', icon: LayoutDashboard, label: 'Dashboard', roles: ['super-admin', 'manager', 'operator', 'admin-warehouse', 'picker', 'packing-checker', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'] },
      { 
        href: '/replenishment', 
        icon: AlertTriangle, 
        label: 'Pusat Tindakan', 
        roles: ['super-admin', 'manager', 'operator', 'admin-warehouse'],
        badge: 'PRIORITAS' // Visual indicator for urgent stock alerts
      },
    ],
  },
  {
    key: 'purchasing',
    label: 'Purchasing',
    icon: ShoppingCart,
    collapsedLabel: 'PO',
    items: [
      { href: '/purchasing', icon: ShoppingCart, label: 'Purchasing', roles: ['super-admin', 'purchasing'] },
    ],
  },
  {
    key: 'operasional',
    label: 'Operasional Gudang',
    icon: Package2,
    collapsedLabel: 'Ops',
    items: [
      { href: '/inbound', icon: PlusCircle, label: 'Inbound', roles: ['super-admin', 'manager', 'admin-warehouse', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'] },
      { href: '/inbound/staging', icon: PackageOpen, label: 'Staging Inbound', roles: ['super-admin', 'manager', 'operator', 'packing-checker', 'admin-warehouse', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'] },
      { href: '/inventory', icon: Box, label: 'Inventory', roles: ['super-admin', 'manager', 'operator', 'packing-checker', 'admin-warehouse', 'picker', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'] },
      { href: '/opname', icon: ClipboardCheck, label: 'Stock Opname', roles: ['super-admin', 'manager', 'operator', 'packing-checker', 'picker', 'admin-warehouse', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'] },
      { href: '/labels', icon: QrCode, label: 'Label Rak & QR', roles: ['super-admin', 'manager', 'admin-warehouse'] },
    ],
  },
  {
    key: 'outbound',
    label: 'Outbound',
    icon: Package,
    collapsedLabel: 'Outbound',
    items: [
      { href: '/outbound', icon: FileText, label: 'Picking List Generator', roles: ['super-admin', 'manager', 'admin-warehouse', 'picker', 'operator', 'packing-checker', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'] },
      { href: '/outbound/picking', icon: ClipboardList, label: 'Picking', roles: ['super-admin', 'manager', 'admin-warehouse', 'picker', 'operator', 'packing-checker', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'] },
      { href: '/outbound/request-order', icon: PackagePlus, label: 'Request Order', roles: ['super-admin', 'manager', 'admin-warehouse', 'operator', 'packing-checker', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'] },
      { href: '/outbound/log', icon: History, label: 'Log Outbound Activity', roles: ['super-admin', 'manager', 'operator', 'packing-checker', 'admin-warehouse', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'] },
    ],
  },
  {
    key: 'order-outlet',
    label: 'Order Outlet',
    icon: PackagePlus,
    collapsedLabel: 'Order',
    items: [
      { href: '/order-outlet', icon: PackagePlus, label: 'Order Outlet', roles: ['outlet', 'super-admin'] },
    ],
  },
  {
    key: 'analisis',
    label: 'Analisis & Laporan',
    icon: BarChart2,
    collapsedLabel: 'Analisis',
    items: [
      { href: '/reports', icon: FileText, label: 'Report', roles: ['super-admin', 'manager', 'admin-warehouse'] },
      { href: '/calculator', icon: Calculator, label: 'Kalkulator Persediaan', roles: ['super-admin', 'manager'] },
      { href: '/analytics', icon: TrendingUp, label: 'Analisis Lanjutan', roles: ['super-admin', 'manager'] },
    ],
  },
  {
    key: 'pengaturan',
    label: 'Pengaturan & Kepatuhan',
    icon: Settings,
    collapsedLabel: 'Setelan',
    items: [
      { href: '/calculator-settings', icon: SlidersHorizontal, label: 'Pengaturan Kalkulator', roles: ['super-admin', 'manager'] },
      { href: '/menu-settings', icon: Settings2, label: 'Pengaturan Menu', roles: ['super-admin'] },
      { href: '/master-data', icon: Database, label: 'Master Data', roles: ['super-admin'] },
      { href: '/rack-settings', icon: Settings2, label: 'Pengaturan Rak', roles: ['super-admin', 'manager', 'admin-warehouse'] },
      { href: '/product-detail', icon: PackageSearch, label: 'Info Product', roles: ['super-admin', 'manager', 'operator', 'packing-checker', 'admin-warehouse'] },
      { href: '/warehouse-optimization', icon: Warehouse, label: 'Optimalisasi Gudang', roles: ['super-admin', 'manager'] },
      { href: '/audit', icon: ShieldCheck, label: 'Audit', roles: ['super-admin', 'manager'] },
      { href: '/users', icon: Users, label: 'Manajemen Pengguna', roles: ['super-admin'] },
      {
        href: 'https://github.com/ronnimulyawan/InventoryControl/releases/latest/download/AYODONG.apk',
        icon: Download,
        label: 'Download APK AYODONG',
        roles: ['super-admin', 'manager', 'operator', 'admin-warehouse', 'purchasing', 'picker', 'outlet', 'packing-checker', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin'],
        badge: 'APK',
        download: true,
      },
    ],
  },
];

export function NavBar() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const role = (session?.user as any)?.role as string | undefined;
  const { entity, setEntity, options } = useEntity();
  
  // Sidebar state
  const { collapsed, toggleCollapsed } = useSidebar();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [entityMenuOpen, setEntityMenuOpen] = useState(false);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});

  // Tombol back Android: tutup menu/dropdown/sheet yang terbuka lebih dulu.
  useAndroidBack(mobileOpen, () => setMobileOpen(false));
  useAndroidBack(entityMenuOpen, () => setEntityMenuOpen(false));
  useAndroidBack(userMenuOpen, () => setUserMenuOpen(false));

  const userMenuRef = useRef<HTMLDivElement>(null);
  const entityMenuRef = useRef<HTMLDivElement>(null);
  const nativeEntityRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      const target = e.target as Node;
      if (userMenuRef.current && !userMenuRef.current.contains(target)) {
        setUserMenuOpen(false);
      }
      // Menu entitas ada di dua tempat (sidebar & header aplikasi). Tutup
      // HANYA bila klik benar-benar di luar keduanya — menutup saat
      // mousedown pada opsi membuat tombol opsi ter-unmount sebelum
      // kliknya terekam, sehingga pilihan entitas tidak pernah diterapkan.
      const inEntityMenu =
        entityMenuRef.current?.contains(target) || nativeEntityRef.current?.contains(target);
      if (!inEntityMenu) {
        setEntityMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  // Close mobile sidebar on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Mode aplikasi native Android: header & navigasi bawah disederhanakan,
  // tombol file Export/Import disembunyikan (CSS .native-app).
  const isNativeApp = useNativeApp();
  const [lainnyaOpen, setLainnyaOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profName, setProfName] = useState('');
  const [profNip, setProfNip] = useState('');
  const [profAvatar, setProfAvatar] = useState('');
  const [profSaving, setProfSaving] = useState(false);
  const [profMsg, setProfMsg] = useState<string | null>(null);
  const [myAvatar, setMyAvatar] = useState('');

  useAndroidBack(lainnyaOpen, () => setLainnyaOpen(false));
  useAndroidBack(profileOpen, () => setProfileOpen(false));

  // Filter sections and items by role + apply menu customization (labels & order)
  const menuCustom = (() => {
    try {
      const raw = localStorage.getItem('menuCustomization');
      if (raw) return JSON.parse(raw);
    } catch {}
    return null;
  })();

  let filteredSections = navSections
    .map((section) => ({
      ...section,
      label: menuCustom?.sectionLabels?.[section.key] || section.label,
      items: section.items.filter((item) => !role || item.roles.includes(role)),
    }))
    .filter((section) => section.items.length > 0);

  if (menuCustom) {
    // Apply item labels & order within each section
    filteredSections = filteredSections.map((section) => {
      const order: string[] | undefined = menuCustom.itemOrders?.[section.key];
      let items = section.items.map((item) => ({
        ...item,
        label: menuCustom.itemLabels?.[item.href] || item.label,
      }));
      if (order && order.length) {
        const byHref = new Map(items.map((i) => [i.href, i]));
        const ordered = order.map((h: string) => byHref.get(h)).filter(Boolean) as typeof items;
        const missing = items.filter((i) => !order.includes(i.href));
        items = [...ordered, ...missing];
      }
      return { ...section, items };
    });
    // Apply section order
    if (Array.isArray(menuCustom.sectionOrder) && menuCustom.sectionOrder.length) {
      const byKey = new Map(filteredSections.map((s) => [s.key, s]));
      const ordered = menuCustom.sectionOrder.map((k: string) => byKey.get(k)).filter(Boolean) as typeof filteredSections;
      const missing = filteredSections.filter((s) => !menuCustom.sectionOrder.includes(s.key));
      filteredSections = [...ordered, ...missing];
    }
  }

  // Default saat aplikasi dibuka: grup Operasional Gudang terbuka; grup lain
  // (Utama, Analisis & Laporan, Pengaturan) tertutup.
  useEffect(() => {
    const initialState: Record<string, boolean> = {};
    filteredSections.forEach((s) => (initialState[s.key] = s.key === 'operasional' || s.key === 'outbound' || s.key === 'purchasing' || s.key === 'order-outlet'));
    setOpenSections(initialState);
  }, [role]);

  const activeEntity = ENTITY_OPTIONS.find((o) => o.value === entity) || ENTITY_OPTIONS[0];

  // Item navigasi bawah ala aplikasi HP (tampil di mobile & aplikasi Android)
  const bottomNavItems = [
    { href: '/', icon: LayoutDashboard, label: 'Dashboard', active: pathname === '/' },
    { href: '/inventory', icon: Box, label: 'Inventory', active: pathname.startsWith('/inventory') },
    (role === 'operator' || role === 'packing-checker')
      ? { href: '/inbound/staging', icon: PackageOpen, label: 'Staging', active: pathname.startsWith('/inbound') }
      : { href: '/inbound', icon: PlusCircle, label: 'Inbound', active: pathname.startsWith('/inbound') },
    { href: '/outbound/log', icon: PackageCheck, label: 'Outbound', active: pathname.startsWith('/outbound') },
  ];

  // Menu bawah minimal untuk aplikasi Android (Stock Keeper/Checker/Inbound):
  // Staging Inbound, Inventory, Picking List, Stock Opname, Lainnya.
  const nativeBottomItems = [
    { href: '/inbound/staging', icon: PackageOpen, label: 'Staging', active: pathname.startsWith('/inbound/staging') },
    { href: '/inventory', icon: Box, label: 'Inventory', active: pathname.startsWith('/inventory') },
    { href: '/outbound/log', icon: PackageCheck, label: 'Outbound', active: pathname.startsWith('/outbound') },
    { href: '/opname', icon: ClipboardCheck, label: 'Opname', active: pathname.startsWith('/opname') },
  ];

  // Menu bawah aplikasi per role: Purchasing & Outlet ringkas, Picker fokus picking.
  const nativeItemsForRole =
    role === 'purchasing'
      ? [
          {
            href: '/purchasing',
            icon: ShoppingCart,
            label: 'Purchasing',
            active: pathname.startsWith('/purchasing'),
          },
        ]
      : role === 'outlet'
        ? [
            {
              href: '/order-outlet',
              icon: PackagePlus,
              label: 'Order',
              active: pathname.startsWith('/order-outlet'),
            },
          ]
        : role === 'picker'
          ? [
              { href: '/inventory', icon: Box, label: 'Inventory', active: pathname.startsWith('/inventory') },
              { href: '/outbound/picking', icon: Package, label: 'Picking', active: pathname === '/outbound/picking' || pathname === '/outbound' },
              { href: '/opname', icon: ClipboardCheck, label: 'Stock Opname', active: pathname.startsWith('/opname') },
            ]
          : role === 'operator' || role === 'packing-checker'
            ? [
                { href: '/inbound/staging', icon: PackageOpen, label: 'Staging Inbound', active: pathname.startsWith('/inbound/staging') },
                { href: '/inventory', icon: Box, label: 'Inventory', active: pathname.startsWith('/inventory') },
                { href: '/opname', icon: ClipboardCheck, label: 'Stock Opname', active: pathname.startsWith('/opname') },
              ]
            : role === 'leader-inbound' || role === 'inbound'
              ? [
                  { href: '/inbound', icon: PlusCircle, label: 'Inbound', active: pathname === '/inbound' || (pathname.startsWith('/inbound') && !pathname.startsWith('/inbound/staging')) },
                  { href: '/inbound/staging', icon: PackageOpen, label: 'Staging Inbound', active: pathname.startsWith('/inbound/staging') },
                  { href: '/inventory', icon: Box, label: 'Inventory', active: pathname.startsWith('/inventory') },
                ]
              : nativeBottomItems;

  // Menu bawah yang dipakai di mobile web maupun aplikasi Android.
  // Role tertentu mendapat susunan menu khusus (sama di web & APK).
  const roleSpecificBottomNav = [
    'purchasing',
    'outlet',
    'picker',
    'operator',
    'packing-checker',
    'leader-inbound',
    'inbound',
  ].includes(role || '');
  const mobileBottomItems = roleSpecificBottomNav
    ? nativeItemsForRole
    : isNativeApp
      ? nativeBottomItems
      : bottomNavItems;

  // Check if a section has an active route
  const isSectionActive = (section: NavSection) =>
    section.items.some((item) =>
      item.download ? false : pathname === item.href || pathname.startsWith(`${item.href}/`)
    );

  // Toggle section open/closed (only in non-collapsed mode)
  const toggleSection = (key: string) => {
    if (!collapsed) {
      setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
    }
  };

  // ---- Profil Pengguna (Nama, Jabatan, NIP, Foto) --------------------------
  async function loadMyProfile() {
    try {
      const res = await fetch('/api/profile');
      if (!res.ok) return;
      const p = await res.json();
      setProfName(p.name || '');
      setProfNip(p.nip || '');
      setProfAvatar(p.avatarUrl || '');
      setMyAvatar(p.avatarUrl || '');
    } catch {
      // abaikan — modal tetap tampil dengan data sesi
    }
  }

  useEffect(() => {
    if (session?.user) loadMyProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.email]);

  function compressPhoto(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const max = 256;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('canvas'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('image'));
      };
      img.src = url;
    });
  }

  async function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setProfMsg(null);
    try {
      setProfAvatar(await compressPhoto(file));
    } catch {
      setProfMsg('Gagal membaca foto. Coba gambar lain.');
    }
  }

  async function handleProfileSave() {
    setProfSaving(true);
    setProfMsg(null);
    try {
      const res = await fetch('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: profName.trim(),
          nip: profNip.trim(),
          avatarUrl: profAvatar,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan profil');
      setMyAvatar(profAvatar);
      setProfMsg('Profil tersimpan dan terlihat oleh semua pengguna.');
    } catch (e: any) {
      setProfMsg(e.message || 'Gagal menyimpan profil');
    } finally {
      setProfSaving(false);
    }
  }

  return (
    <>
      {/* Mobile Top Header — aplikasi Android: hanya tombol pengubah entitas
          (tanpa tombol menu, logo, dan nama aplikasi) */}
      {isNativeApp ? (
        <header
          className="lg:hidden fixed top-0 inset-x-0 z-40 bg-sidebar text-sidebar-foreground border-b border-sidebar-border shadow-sm"
          style={{ paddingTop: 'var(--safe-top)' }}
        >
          <div className="relative flex items-center justify-between px-4 h-16" ref={nativeEntityRef}>
            <button
              onClick={() => setEntityMenuOpen(!entityMenuOpen)}
              className={cn(
                'flex items-center gap-2 px-3 py-2 rounded-xl border text-sm font-semibold',
                ENTITY_COLORS[entity].bg,
                ENTITY_COLORS[entity].border
              )}
              aria-label="Ubah entitas"
            >
              <Globe className={cn('h-4 w-4', ENTITY_TEXT_LIGHT[entity])} />
              <span className={ENTITY_TEXT_LIGHT[entity]}>{activeEntity.label}</span>
              <ChevronDown className={cn('h-4 w-4 transition-transform text-sidebar-foreground/60', entityMenuOpen && 'rotate-180')} />
            </button>
            <button
              onClick={() => setEntityMenuOpen(!entityMenuOpen)}
              className={cn(
                'flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold border',
                ENTITY_COLORS[entity].bg,
                ENTITY_TEXT_LIGHT[entity],
                ENTITY_COLORS[entity].border
              )}
              aria-label="Entitas aktif"
            >
              <span className={cn('inline-block h-2 w-2 rounded-full', entity === 'BBB' ? 'bg-amber-500' : entity === 'BBT' ? 'bg-sky-500' : 'bg-purple-500')} />
              <span>{activeEntity.short}</span>
            </button>
            {entityMenuOpen && (
              <div className="absolute left-3 right-3 top-full mt-2 z-50 rounded-xl bg-popover text-popover-foreground shadow-xl border border-border overflow-hidden p-1">
                <div className="px-3 py-1.5 text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                  Pilih Entitas Gudang
                </div>
                {options.map((opt) => (
                  <button
                    key={opt.value}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setEntity(opt.value);
                      setEntityMenuOpen(false);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setEntity(opt.value);
                      setEntityMenuOpen(false);
                    }}
                    className={cn(
                      'w-full flex items-center gap-2.5 px-3 py-2.5 text-sm rounded-lg font-medium text-left transition-colors hover:bg-muted',
                      entity === opt.value && 'bg-primary/10 text-primary font-semibold'
                    )}
                  >
                    <span className={cn('inline-block h-2.5 w-2.5 rounded-full', opt.value === 'BBB' ? 'bg-amber-500' : opt.value === 'BBT' ? 'bg-sky-500' : 'bg-purple-500')} />
                    <span className="flex-1 truncate">{opt.label}</span>
                    {entity === opt.value && <span className="text-primary font-bold">✓</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </header>
      ) : (
      <header
        className="lg:hidden fixed top-0 inset-x-0 z-40 bg-sidebar text-sidebar-foreground border-b border-sidebar-border shadow-sm"
        style={{ paddingTop: 'var(--safe-top)' }}
      >
        <div className="flex items-center justify-between px-4 h-16">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setMobileOpen(true)}
            className="p-2 rounded-lg hover:bg-sidebar-accent text-sidebar-foreground transition-colors"
            aria-label="Buka Menu"
          >
            <Menu className="h-6 w-6" />
          </button>
          <Link href="/" className="flex items-center gap-2 font-bold text-sidebar-foreground">
            <img
              src="/logo-ayodong.png"
              alt="AYODONG"
              className="h-8 w-8 rounded-lg flex-shrink-0"
            />
            <span className="text-base tracking-tight">AYODONG</span>
          </Link>
        </div>

        <div className="flex items-center gap-2">
          {/* Mobile Entity Badge */}
          <button
            onClick={() => setEntityMenuOpen(!entityMenuOpen)}
            className={cn(
              'flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border',
              ENTITY_COLORS[entity].bg,
              ENTITY_TEXT_LIGHT[entity],
              ENTITY_COLORS[entity].border
            )}
          >
            <Globe className="h-3 w-3" />
            <span>{activeEntity.short}</span>
          </button>
        </div>
        </div>
      </header>
      )}

      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-background/80 backdrop-blur-sm z-50 lg:hidden transition-opacity"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar (Desktop & Mobile Drawer) */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex flex-col bg-sidebar text-sidebar-foreground border-r border-sidebar-border transition-all duration-300 ease-in-out',
          collapsed ? 'w-16 lg:w-16' : 'w-64 lg:w-64',
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        )}
        style={{ paddingTop: 'var(--safe-top)', paddingBottom: 'var(--safe-bottom)' }}
      >
        {/* Sidebar Header */}
        <div className="flex items-center justify-between px-4 h-16 border-b border-sidebar-border">
          <Link
            href="/"
            className={cn(
              'flex items-center gap-3 font-bold text-sidebar-foreground overflow-hidden transition-all',
              collapsed && 'lg:justify-center lg:w-full'
            )}
          >
            <img
              src="/logo-ayodong.png"
              alt="AYODONG"
              className="h-9 w-9 rounded-xl flex-shrink-0 shadow-sm"
            />
            {!collapsed && (
              <div className="flex flex-col min-w-0">
                <span className="text-base font-bold leading-none tracking-tight">AYODONG</span>
                <span className="text-[10px] tracking-tight text-sidebar-foreground/60 mt-0.5 whitespace-nowrap">Warehouse Management System</span>
              </div>
            )}
          </Link>

          {/* Collapse Toggle (Desktop only) */}
          <button
            onClick={toggleCollapsed}
            className="hidden lg:flex items-center justify-center h-8 w-8 rounded-lg hover:bg-sidebar-accent text-sidebar-foreground/70 hover:text-sidebar-accent-foreground transition-colors"
            title={collapsed ? 'Perluas Sidebar' : 'Ciutkan Sidebar'}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>

          {/* Mobile Close */}
          <button
            onClick={() => setMobileOpen(false)}
            className="lg:hidden p-2 rounded-lg hover:bg-sidebar-accent text-sidebar-foreground/70"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Entity Selector Section */}
        <div className="p-3 border-b border-sidebar-border relative" ref={entityMenuRef}>
          <button
            onClick={(e) => {
              e.stopPropagation();
              setEntityMenuOpen(!entityMenuOpen);
            }}
            className={cn(
              'w-full flex items-center justify-between gap-2 p-2.5 rounded-xl border transition-all',
              ENTITY_COLORS[entity].bg,
              ENTITY_COLORS[entity].border,
              'hover:opacity-90 shadow-sm'
            )}
          >
            <div className="flex items-center gap-2.5 overflow-hidden">
              <div className={cn('p-1.5 rounded-lg bg-white/10', ENTITY_TEXT_LIGHT[entity])}>
                <Globe className="h-4 w-4 flex-shrink-0" />
              </div>
              {!collapsed && (
                <div className="flex flex-col text-left truncate">
                  <span className={cn('text-xs font-bold leading-tight', ENTITY_TEXT_LIGHT[entity])}>
                    {activeEntity.label}
                  </span>
                  <span className="text-[10px] text-sidebar-foreground/60">Entitas Aktif</span>
                </div>
              )}
            </div>
            {!collapsed && <ChevronDown className={cn('h-4 w-4 transition-transform text-sidebar-foreground/60', entityMenuOpen && 'rotate-180')} />}
          </button>

          {/* Entity Dropdown Menu */}
          {entityMenuOpen && (
            <div className={cn(
              'absolute z-50 mt-2 rounded-xl bg-popover text-popover-foreground shadow-xl border border-border overflow-hidden p-1',
              collapsed ? 'left-full ml-2 w-56 top-3' : 'left-3 right-3'
            )}>
              <div className="px-3 py-1.5 text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                Pilih Entitas Gudang
              </div>
              {options.map((opt) => (
                <button
                  key={opt.value}
                  onClick={(e) => {
                    e.stopPropagation();
                    setEntity(opt.value);
                    setEntityMenuOpen(false);
                  }}
                  className={cn(
                    'w-full flex items-center gap-2.5 px-3 py-2 text-xs rounded-lg font-medium text-left transition-colors hover:bg-muted',
                    entity === opt.value && 'bg-primary/10 text-primary font-semibold'
                  )}
                >
                  <span
                    className={cn(
                      'inline-block h-2.5 w-2.5 rounded-full',
                      opt.value === 'BBB' ? 'bg-amber-500' : opt.value === 'BBT' ? 'bg-sky-500' : 'bg-purple-500'
                    )}
                  />
                  <span className="flex-1 truncate">{opt.label}</span>
                  {entity === opt.value && <span className="text-primary font-bold">✓</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Navigation Sections */}
        <div className={cn('flex-1 px-3 py-4 space-y-2', !collapsed && 'overflow-y-auto')}>
          {collapsed ? (
            // COLLAPSED MODE: Flat icon list with subtle group dividers. No scroll
            // wrapper — the compact 12 icons fit a standard viewport.
            <div className="space-y-1">
              {filteredSections.map((section, sectionIndex) => (
                <div
                  key={section.key}
                  className={cn(
                    'space-y-1',
                    sectionIndex > 0 && 'pt-2 mt-1 border-t border-sidebar-border'
                  )}
                >
                  {section.items.map((item) => {
                    const isActive = !item.download && pathname === item.href;
                    const inner = (
                      <>
                        <item.icon className={cn('h-5 w-5 flex-shrink-0 transition-transform group-hover:scale-110', isActive ? 'text-primary-foreground' : 'text-sidebar-foreground/70 group-hover:text-sidebar-accent-foreground')} />
                        {/* Tooltip for collapsed mode */}
                        <div className="absolute left-full ml-3 px-3 py-1.5 bg-popover text-popover-foreground text-xs font-medium rounded-lg shadow-md border border-border whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-50">
                          {section.collapsedLabel} › {item.label}
                        </div>
                      </>
                    );
                    const cls = cn(
                      'flex justify-center py-2 rounded-lg text-sm font-medium transition-all group relative',
                      isActive
                        ? 'bg-primary text-primary-foreground shadow-md'
                        : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                    );
                    return item.download ? (
                      <a
                        key={item.href}
                        href={item.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={item.label}
                        className={cls}
                      >
                        {inner}
                      </a>
                    ) : (
                      <Link key={item.href} href={item.href} title={item.label} className={cls}>
                        {inner}
                      </Link>
                    );
                  })}
                </div>
              ))}
            </div>
          ) : (
            // EXPANDED MODE: Grouped sections with collapsible headers
            filteredSections.map((section) => {
              const sectionOpen = openSections[section.key];
              const active = isSectionActive(section);

              return (
                <div key={section.key} className="space-y-1">
                  <button
                    onClick={() => toggleSection(section.key)}
                    className={cn(
                      'w-full flex items-center justify-start gap-2.5 px-3 py-1.5 rounded-lg text-left text-xs font-bold uppercase tracking-wider transition-colors hover:bg-sidebar-accent/60',
                      'text-sidebar-foreground/60'
                    )}
                    style={{ paddingLeft: '0.75rem' }}
                  >
                    <span className="flex-1 truncate text-left">{section.label}</span>
                    {!sectionOpen && <ChevronDown className="h-4 w-4 transition-transform rotate-90 text-sidebar-foreground/60" />}
                    {sectionOpen && <ChevronDown className="h-4 w-4 transition-transform rotate-180 text-sidebar-foreground/60" />}
                    {active && <span className="h-1.5 w-1.5 rounded-full bg-primary" />}
                  </button>

                  {/* Section Items - collapsible in expanded mode */}
                  <div
                    className={cn(
                      'overflow-hidden transition-all duration-200 ease-in-out ml-1',
                      !sectionOpen ? 'max-h-0 opacity-0' : 'max-h-96 opacity-100'
                    )}
                  >
                    {section.items.map((item) => {
                      const isActive = !item.download && pathname === item.href;
                      const content = (
                        <>
                          <span className="truncate flex-1">{item.label}</span>
                          {item.badge && (
                            <span className="ml-auto px-1.5 py-0.5 text-[9px] font-bold rounded bg-primary/25 text-blue-100 border border-primary/40">
                              {item.badge}
                            </span>
                          )}
                        </>
                      );
                      const cls = item.download
                        ? 'flex items-center gap-3 pl-8 pr-3 py-2 mt-1 rounded-lg text-sm font-semibold transition-all border border-primary/40 bg-primary/15 text-sidebar-foreground hover:bg-primary/25'
                        : cn(
                            'flex items-center gap-3 pl-8 pr-3 py-2 rounded-lg text-sm font-medium transition-all group relative',
                            isActive
                              ? 'bg-primary text-primary-foreground shadow-md font-semibold'
                              : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                          );
                      return item.download ? (
                        <a
                          key={item.href}
                          href={item.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          download
                          className={cls}
                        >
                          {content}
                        </a>
                      ) : (
                        <Link key={item.href} href={item.href} className={cls}>
                          {content}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* User Profile & Footer */}
        {session?.user && (
          <div className="p-3 border-t border-sidebar-border relative" ref={userMenuRef}>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setUserMenuOpen(!userMenuOpen);
              }}
              className={cn(
                'w-full flex items-center gap-3 p-2 rounded-xl hover:bg-sidebar-accent transition-colors text-left group',
                collapsed && 'justify-center'
              )}
            >
              {myAvatar ? (
                <img
                  src={myAvatar}
                  alt="Foto profil"
                  className="h-9 w-9 rounded-full object-cover flex-shrink-0 shadow-sm"
                />
              ) : (
                <div className="h-9 w-9 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold flex-shrink-0 shadow-sm">
                  {session.user.email?.[0]?.toUpperCase() || 'U'}
                </div>
              )}
              {!collapsed && (
                <div className="flex flex-col truncate flex-1">
                  <span className="text-xs font-semibold text-sidebar-foreground truncate">{session.user.email}</span>
                  <span className={cn('inline-block text-[10px] font-medium px-2 py-0.5 rounded-full border mt-0.5 w-fit', ROLE_BADGE[role || 'operator'])}>
                    {ROLE_LABELS[role || 'operator']}
                  </span>
                </div>
              )}
            </button>

            {/* User Dropdown Menu */}
            {userMenuOpen && (
              <div className={cn(
                'absolute z-50 bottom-full mb-2 rounded-xl bg-popover text-popover-foreground shadow-xl border border-border overflow-hidden p-1',
                collapsed ? 'left-full ml-2 w-56 bottom-0' : 'left-3 right-3'
              )}>
                <div className="px-3 py-2 border-b border-border">
                  <p className="text-xs font-semibold truncate text-foreground">{session.user.email}</p>
                  <p className="text-[11px] text-muted-foreground capitalize mt-0.5">Role: {role}</p>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setUserMenuOpen(false);
                    setProfileOpen(true);
                    loadMyProfile();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2.5 text-xs hover:bg-muted rounded-lg font-medium transition-colors mt-1"
                >
                  <UserCircle2 className="h-4 w-4" />
                  <span>Profil Saya</span>
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    signOut({ callbackUrl: '/login' });
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2.5 text-xs text-destructive hover:bg-destructive/10 rounded-lg font-medium transition-colors mt-1"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Keluar Sistem</span>
                </button>
              </div>
            )}
          </div>
        )}
      </aside>

      {/* Bottom navigation — pola aplikasi HP pada umumnya (mobile & aplikasi Android) */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-sidebar/95 backdrop-blur-md border-t border-sidebar-border shadow-[0_-4px_20px_rgba(0,0,0,0.35)]"
        style={{ paddingBottom: 'var(--safe-bottom)' }}
        aria-label="Navigasi bawah aplikasi"
      >
        <div
          className="grid"
          style={{
            gridTemplateColumns: `repeat(${mobileBottomItems.length + 1}, minmax(0, 1fr))`,
          }}
        >
          {mobileBottomItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex flex-col items-center justify-center gap-0.5 min-h-[56px] py-1.5 text-[10px] font-medium transition-colors',
                item.active ? 'text-primary' : 'text-sidebar-foreground/60 active:text-sidebar-accent-foreground'
              )}
            >
              <item.icon className="h-[22px] w-[22px]" />
              <span>{item.label}</span>
            </Link>
          ))}
          {isNativeApp ? (
            <button
              type="button"
              onClick={() => setLainnyaOpen(true)}
              className="flex flex-col items-center justify-center gap-0.5 min-h-[56px] py-1.5 text-[10px] font-medium text-sidebar-foreground/60 active:text-sidebar-accent-foreground transition-colors"
              aria-label="Menu lainnya"
            >
              <Menu className="h-[22px] w-[22px]" />
              <span>Lainnya</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex flex-col items-center justify-center gap-0.5 min-h-[56px] py-1.5 text-[10px] font-medium text-sidebar-foreground/60 active:text-sidebar-accent-foreground transition-colors"
              aria-label="Buka menu lengkap"
            >
              <Menu className="h-[22px] w-[22px]" />
              <span>Menu</span>
            </button>
          )}
        </div>
      </nav>

      {/* Sheet "Lainnya" — aplikasi Android */}
      {isNativeApp && lainnyaOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-background/70 backdrop-blur-sm"
            onClick={() => setLainnyaOpen(false)}
          />
          <div
            className="absolute inset-x-0 bottom-0 rounded-t-2xl bg-sidebar text-sidebar-foreground border-t border-sidebar-border p-4 shadow-2xl"
            style={{ paddingBottom: 'calc(var(--safe-bottom) + 1rem)' }}
          >
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-bold">Lainnya</h2>
              <button
                onClick={() => setLainnyaOpen(false)}
                className="p-2 rounded-lg hover:bg-sidebar-accent transition-colors"
                aria-label="Tutup menu lainnya"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-1 max-h-[55vh] overflow-y-auto">
              {(() => {
                const shown = new Set(nativeItemsForRole.map((i) => i.href));
                const seen = new Set<string>();
                const items = filteredSections
                  .flatMap((s) => s.items)
                  .filter((item) => !item.download && !shown.has(item.href) && !seen.has(item.href))
                  .filter((item) => {
                    if (seen.has(item.href)) return false;
                    seen.add(item.href);
                    return true;
                  });
                if (items.length === 0) {
                  return (
                    <p className="px-3 py-2 text-xs text-sidebar-foreground/60">
                      Semua menu utama sudah ada di navigasi bawah.
                    </p>
                  );
                }
                return items.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setLainnyaOpen(false)}
                    className="w-full flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-sidebar-accent transition-colors font-medium"
                  >
                    <item.icon className="h-5 w-5" /> {item.label}
                  </Link>
                ));
              })()}
              <button
                type="button"
                onClick={() => {
                  setLainnyaOpen(false);
                  setProfileOpen(true);
                  loadMyProfile();
                }}
                className="w-full flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-sidebar-accent transition-colors font-medium text-left"
              >
                <UserCircle2 className="h-5 w-5" /> Profile Pengguna
              </button>
              <button
                type="button"
                onClick={() => signOut({ callbackUrl: '/login' })}
                className="w-full flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-destructive/10 text-destructive transition-colors font-medium text-left"
              >
                <LogOut className="h-5 w-5" /> Logout
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Profil Pengguna: Nama, Jabatan, NIP, Foto */}
      <Dialog open={profileOpen} onOpenChange={setProfileOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Profil Pengguna</DialogTitle>
            <DialogDescription>
              Nama, NIP, dan foto tampil untuk semua pengguna. Jabatan mengikuti role akun Anda.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex flex-col items-center gap-2">
              {profAvatar ? (
                <img
                  src={profAvatar}
                  alt="Foto profil"
                  className="h-24 w-24 rounded-full object-cover border border-border shadow-sm"
                />
              ) : (
                <div className="h-24 w-24 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-3xl font-bold shadow-sm">
                  {(profName || session?.user?.email || 'U')[0].toUpperCase()}
                </div>
              )}
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-input bg-background text-sm font-medium cursor-pointer hover:bg-accent transition-colors">
                <Camera className="h-4 w-4" /> Ubah Foto
                <input type="file" accept="image/*" className="hidden" onChange={handlePhotoChange} />
              </label>
              {profAvatar && (
                <button
                  type="button"
                  onClick={() => setProfAvatar('')}
                  className="text-xs text-destructive hover:underline"
                >
                  Hapus foto
                </button>
              )}
            </div>
            <div className="space-y-2">
              <label htmlFor="prof-name" className="text-sm font-medium">Nama</label>
              <Input
                id="prof-name"
                value={profName}
                onChange={(e) => setProfName(e.target.value)}
                placeholder="Nama lengkap"
                maxLength={100}
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Jabatan</label>
              <Input value={ROLE_LABELS[role || 'operator'] || role || 'Stockkeeper'} disabled />
            </div>
            <div className="space-y-2">
              <label htmlFor="prof-nip" className="text-sm font-medium">NIP</label>
              <Input
                id="prof-nip"
                value={profNip}
                onChange={(e) => setProfNip(e.target.value)}
                placeholder="Nomor induk pegawai"
                maxLength={50}
              />
            </div>
            <p className="text-xs text-muted-foreground">{session?.user?.email}</p>
          </div>
          {profMsg && (
            <div className="p-3 rounded-lg border border-border bg-muted/40 text-sm">{profMsg}</div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setProfileOpen(false)} disabled={profSaving}>
              Batal
            </Button>
            <Button type="button" onClick={handleProfileSave} disabled={profSaving}>
              {profSaving ? 'Menyimpan...' : 'Simpan Profil'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}