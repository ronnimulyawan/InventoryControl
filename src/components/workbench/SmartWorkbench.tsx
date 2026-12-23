'use client';

import { useSession } from 'next-auth/react';
import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { detectNativeApp } from '@/hooks/useNativeApp';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  PackageSearch,
  ClipboardList,
  BarChart3,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ChevronRight,
  Menu,
  X,
  Settings,
  User,
  LogOut,
  Bell,
  Search,
  Filter,
  Plus,
  Download,
  Upload,
  Eye,
  Edit,
  Trash2,
  Archive,
  TrendingUp,
  ShieldCheck,
  Warehouse,
  FileSpreadsheet,
} from 'lucide-react';
import { format } from 'date-fns';
import { id as localeId } from 'date-fns/locale';
import { auth } from '@/lib/auth';
import { useEntity } from '@/hooks/useEntity';

interface WorkItem {
  id: string;
  type: 'picking' | 'opname' | 'replenishment' | 'inbound';
  title: string;
  subtitle: string;
  priority: 'urgent' | 'high' | 'normal';
  count?: number;
  href: string;
  actionLabel: string;
  icon: React.ReactNode;
  badge?: string;
  dueDate?: Date;
}

interface InsightCard {
  title: string;
  value: string | number;
  subtitle: string;
  trend?: 'up' | 'down' | 'neutral';
  icon: React.ReactNode;
  href?: string;
  actionLabel?: string;
  variant?: 'default' | 'warning' | 'success' | 'info';
}

const ROLE_CONFIG = {
  operator: {
    label: 'Stockkeeper',
    primaryColor: 'bg-blue-500',
    workTypes: ['picking', 'opname', 'inbound'] as const,
    showInsights: false,
    showQuickActions: true,
  },
  manager: {
    label: 'Manager',
    primaryColor: 'bg-amber-500',
    workTypes: ['picking', 'opname', 'replenishment', 'inbound'] as const,
    showInsights: true,
    showQuickActions: true,
  },
  'super-admin': {
    label: 'Super Admin',
    primaryColor: 'bg-purple-500',
    workTypes: ['picking', 'opname', 'replenishment', 'inbound'] as const,
    showInsights: true,
    showQuickActions: true,
  },
  purchasing: {
    label: 'Purchasing',
    primaryColor: 'bg-orange-500',
    workTypes: [] as const,
    showInsights: false,
    showQuickActions: false,
  },
  'admin-warehouse': {
    label: 'Admin Warehouse',
    primaryColor: 'bg-teal-500',
    workTypes: ['picking', 'opname', 'replenishment', 'inbound'] as const,
    showInsights: false,
    showQuickActions: true,
  },
  picker: {
    label: 'Picker',
    primaryColor: 'bg-cyan-500',
    workTypes: ['picking'] as const,
    showInsights: false,
    showQuickActions: true,
  },
  outlet: {
    label: 'Outlet',
    primaryColor: 'bg-pink-500',
    workTypes: [] as const,
    showInsights: false,
    showQuickActions: false,
  },
  'packing-checker': {
    label: 'Packing & Checker',
    primaryColor: 'bg-emerald-500',
    workTypes: ['picking', 'opname', 'inbound'] as const,
    showInsights: false,
    showQuickActions: true,
  },
  'admin-logistic': {
    label: 'Admin Logistic',
    primaryColor: 'bg-indigo-500',
    workTypes: ['picking', 'opname', 'inbound'] as const,
    showInsights: false,
    showQuickActions: true,
  },
  'leader-stockkeeper': {
    label: 'Leader Stockkeeper',
    primaryColor: 'bg-lime-600',
    workTypes: ['picking', 'opname', 'inbound'] as const,
    showInsights: false,
    showQuickActions: true,
  },
  'leader-inbound': {
    label: 'Leader Inbound',
    primaryColor: 'bg-sky-600',
    workTypes: ['picking', 'opname', 'inbound'] as const,
    showInsights: false,
    showQuickActions: true,
  },
  inbound: {
    label: 'Inbound',
    primaryColor: 'bg-blue-600',
    workTypes: ['picking', 'opname', 'inbound'] as const,
    showInsights: false,
    showQuickActions: true,
  },
  'telesales-admin': {
    label: 'Telesales Admin',
    primaryColor: 'bg-fuchsia-600',
    workTypes: ['picking', 'opname', 'inbound'] as const,
    showInsights: false,
    showQuickActions: true,
  },
} as const;

export function SmartWorkbench() {
  const { data: session, status } = useSession();
  const [workItems, setWorkItems] = useState<WorkItem[]>([]);
  const [insights, setInsights] = useState<InsightCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    myWork: true,
    insights: true,
    quickActions: true,
  });

  const role = (session?.user as any)?.role || 'operator';
  const { entity } = useEntity();
  const config = ROLE_CONFIG[role as keyof typeof ROLE_CONFIG] || ROLE_CONFIG.operator;
  const userName = (session?.user as any)?.name || 'User';
  const userEmail = (session?.user as any)?.email || '';
  const router = useRouter();

  // Aplikasi Android tidak menampilkan Dashboard: langsung ke Staging
  // Inbound (pengaman bila user-agent muatan pertama belum terpasang).
  useEffect(() => {
    if (!detectNativeApp()) return;
    if (role === 'picker') router.replace('/outbound/picking');
    else if (role === 'leader-inbound' || role === 'inbound') router.replace('/inbound');
    else if (role !== 'purchasing' && role !== 'outlet') router.replace('/inbound/staging');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch work items and insights based on role
  useEffect(() => {
    async function loadData() {
      setLoading(true);
      try {
        // Fetch work items
        const [stagingRes, opnameRes, calculatorRes] = await Promise.allSettled([
          fetch('/api/inbound/staging').then(r => r.json()),
          fetch(`/api/stock-opname?action=list&ent=${entity}`).then(r => r.json()),
          fetch(`/api/inventory/calculator?ent=${entity}`).then(r => r.json()),
        ]);
        const calculatorData: any[] =
          calculatorRes.status === 'fulfilled' && Array.isArray(calculatorRes.value) ? calculatorRes.value : [];

        const items: WorkItem[] = [];

        // Staging inbound: barang dari Admin yang belum ditempatkan Stockkeeper ke rak
        if (stagingRes.status === 'fulfilled' && stagingRes.value?.lots?.length) {
          const lots = stagingRes.value.lots;
          const totalQty =
            stagingRes.value.totals?.totalQty ??
            lots.reduce((s: number, l: any) => s + (l.qty || 0), 0);
          items.push({
            id: 'staging-inbound',
            type: 'inbound',
            title: `Staging: ${lots.length} SKU menunggu penempatan`,
            subtitle: `${totalQty.toLocaleString('id-ID')} unit di ${[...new Set(lots.map((l: any) => l.stageRackId))].join(', ')}`,
            priority: 'high',
            count: totalQty,
            href: '/inbound/staging',
            actionLabel: 'Tempatkan Barang',
            icon: <Warehouse className="h-5 w-5" />,
            badge: 'STAGING',
          });
        }

        // Opname dengan selisih di luar toleransi (bentuk respons action=list)
        if (opnameRes.status === 'fulfilled' && Array.isArray(opnameRes.value)) {
          opnameRes.value
            .filter((o: any) => o.toleranceStatus === 'Selisih')
            .slice(0, 5)
            .forEach((o: any, i: number) => {
              items.push({
                id: `opname-${o.rackId}-${o.skuName}-${i}`,
                type: 'opname',
                title: `Opname selisih: ${o.skuName}`,
                subtitle: `Rak ${o.rackId} • Selisih ${o.variance}`,
                priority: o.selisihRp && Math.abs(o.selisihRp) > 100000 ? 'urgent' : 'high',
                href: '/opname',
                actionLabel: 'Periksa Opname',
                icon: <ClipboardList className="h-5 w-5" />,
                badge: o.selisihRp ? `Rp ${Math.abs(o.selisihRp).toLocaleString('id-ID')}` : undefined,
              });
            });
        }

        // SKU kritis dari kalkulator (stok di bawah ROP / cakupan < lead time)
        if ((config.workTypes as readonly string[]).includes('replenishment')) {
          calculatorData
            .filter((r: any) => r.status === 'KRITIS')
            .slice(0, 5)
            .forEach((r: any, i: number) => {
              items.push({
                id: `replenish-${r.entitas}-${r.skuName}-${i}`,
                type: 'replenishment',
                title: `Restock: ${r.skuName}`,
                subtitle: `Stok: ${r.currentStock} • ROP: ${Math.round(r.ropQty)} • ${r.entitas}`,
                priority: r.doi < 1 ? 'urgent' : 'high',
                count: Math.ceil(r.saranOrderQty),
                href: '/replenishment',
                actionLabel: 'Lihat Pusat Tindakan',
                icon: <TrendingUp className="h-5 w-5" />,
                badge: 'KRITIS',
              });
            });
        }

        // (Catatan: antrean inbound nyata adalah Staging di atas.)

        // Sort by priority and limit
        const priorityOrder = { urgent: 0, high: 1, normal: 2 };
        items.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);
        setWorkItems(items.slice(0, 10));

        // Fetch insights for managers/admins
        if (config.showInsights) {
          const [analyticsRes, auditRes] = await Promise.allSettled([
            fetch(`/api/analytics?ent=${entity}`).then(r => r.json()),
            fetch(`/api/compliance/sox?ent=${entity}`).then(r => r.json()),
          ]);

          const insightCards: InsightCard[] = [];

          if (analyticsRes.status === 'fulfilled' && analyticsRes.value?.summary) {
            const a = analyticsRes.value.summary;
            insightCards.push(
              {
                title: 'Total Nilai Persediaan',
                value: `Rp ${a.totalInventoryValue?.toLocaleString('id-ID') || '0'}`,
                subtitle: `${a.totalSkus ?? a.skuCount ?? 0} SKU • ${a.activeSkus ?? 0} aktif • ${(a.totalStockQty ?? 0).toLocaleString('id-ID')} unit`,
                icon: <PackageSearch className="h-5 w-5 text-blue-500" />,
                href: '/analytics',
                actionLabel: 'Lihat Detail',
                variant: 'info',
              },
              {
                title: 'Inventory Turnover',
                value: `${a.avgTurnover?.toFixed(1) || '0'}x / tahun`,
                subtitle: a.avgTurnover && a.avgTurnover < 4 ? 'Di bawah target' : 'Sehat',
                trend: a.avgTurnover && a.avgTurnover < 4 ? 'down' : 'up',
                icon: <TrendingUp className="h-5 w-5 text-amber-500" />,
                href: '/analytics',
                actionLabel: 'Analisis',
                variant: a.avgTurnover && a.avgTurnover < 4 ? 'warning' : 'success',
              },
              {
                title: 'Biaya Menyimpan / Tahun',
                value: `Rp ${a.totalCarryingCost?.toLocaleString('id-ID') || '0'}`,
                subtitle: 'Asumsi 20% dari nilai stok',
                icon: <BarChart3 className="h-5 w-5 text-emerald-500" />,
                href: '/analytics',
                actionLabel: 'Breakdown',
              },
              {
                title: 'SKU Butuh Perhatian',
                value: a.criticalSkus || 0,
                subtitle: 'KRITIS / DOI < 0 / Dead Stock',
                trend: (a.criticalSkus || 0) > 0 ? 'up' : 'neutral',
                icon: <AlertTriangle className="h-5 w-5 text-red-500" />,
                href: '/replenishment',
                actionLabel: 'Tindak Lanjuti',
                variant: (a.criticalSkus || 0) > 0 ? 'warning' : 'success',
              }
            );
          }

          if (auditRes.status === 'fulfilled' && auditRes.value?.reconciliation) {
            const s = auditRes.value.reconciliation;
            insightCards.push({
              title: 'Rekonsiliasi SOX',
              value: `${s.variancePercent?.toFixed(2) || '0'}% varians`,
              subtitle: s.exceedsTolerance ? 'Melebihi toleransi 1%' : `Selisih Rp ${(s.difference || 0).toLocaleString('id-ID')} • ${(s.totalQty || 0).toLocaleString('id-ID')} unit`,
              trend: s.exceedsTolerance ? 'up' : 'neutral',
              icon: <ShieldCheck className="h-5 w-5 text-purple-500" />,
              href: '/audit',
              actionLabel: 'Review',
              variant: s.exceedsTolerance ? 'warning' : 'success',
            });
          }

          if (calculatorData.length) {
            const kritisCount = calculatorData.filter((r: any) => r.status === 'KRITIS').length;
            const withCostCount = calculatorData.filter((r: any) => (r.unitCost || 0) > 0).length;
            insightCards.push({
              title: 'Kalkulator Inventory',
              value: `${kritisCount} KRITIS`,
              subtitle: `${calculatorData.length} SKU dihitung • ${withCostCount} punya harga`,
              trend: kritisCount > 0 ? 'up' : 'neutral',
              icon: <BarChart3 className="h-5 w-5 text-sky-500" />,
              href: '/calculator',
              actionLabel: 'Buka Kalkulator',
              variant: kritisCount > 0 ? 'warning' : 'info',
            });
          }

          setInsights(insightCards);
        }
      } catch (err) {
        console.error('Failed to load workbench data:', err);
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, [config.showInsights, session, entity]);

  const toggleSection = (section: string) => {
    setExpandedSections(prev => ({ ...prev, [section]: !prev[section] }));
  };

  const getPriorityBadge = (priority: WorkItem['priority']) => {
    const variants = {
      urgent: 'bg-red-500/20 text-red-400 border-red-500/30',
      high: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
      normal: 'bg-slate-500/20 text-slate-400 border-slate-500/30',
    };
    const labels = { urgent: 'URGENT', high: 'HIGH', normal: 'NORMAL' };
    return (
      <Badge variant="outline" className={variants[priority]}>
        {labels[priority]}
      </Badge>
    );
  };

  const getInsightVariant = (variant: InsightCard['variant'] = 'default') => {
    const variants = {
      default: 'bg-slate-800/50 border-slate-700',
      warning: 'bg-amber-500/10 border-amber-500/30',
      success: 'bg-emerald-500/10 border-emerald-500/30',
      info: 'bg-blue-500/10 border-blue-500/30',
    };
    return variants[variant];
  };

  if (status === 'loading') {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Loader2 className="h-10 w-10 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return null;
  }

  const hasWork = workItems.length > 0;
  const urgentCount = workItems.filter(w => w.priority === 'urgent').length;
  const highCount = workItems.filter(w => w.priority === 'high').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Selamat datang, <span className="text-primary">{userName}</span>
          </h1>
          <p className="text-muted-foreground mt-1">
            {config.label} • {format(new Date(), 'EEEE, d MMMM yyyy', { locale: localeId })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className={`${config.primaryColor} text-[11px] font-medium`}>
            {config.label}
          </Badge>
          <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-foreground">
            <Bell className="h-5 w-5" />
          </Button>
          <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-foreground">
            <Settings className="h-5 w-5" />
          </Button>
        </div>
      </div>

      {/* Alert Banner for Urgent Items */}
      {urgentCount > 0 && (
        <div className="flex items-center gap-3 p-4 bg-red-500/10 border border-red-500/30 rounded-lg">
          <AlertTriangle className="h-5 w-5 text-red-400 flex-shrink-0" />
          <div className="flex-1">
            <p className="font-medium text-red-300">
              {urgentCount} item{urgentCount > 1 ? 's' : ''} URGENT memerlukan perhatian segera
            </p>
            <p className="text-sm text-red-400/80">
              Fokuskan pada pekerjaan berbadge merah di bawah ini
            </p>
          </div>
        </div>
      )}

      {/* My Work Section */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => toggleSection('myWork')}
              className="text-muted-foreground hover:text-foreground"
              aria-label={expandedSections.myWork ? 'Collapse' : 'Expand'}
            >
              {expandedSections.myWork ? <ChevronRight className="h-5 w-5 rotate-90" /> : <ChevronRight className="h-5 w-5" />}
            </Button>
            <h2 className="text-lg font-semibold">Pekerjaan Saya</h2>
            {hasWork && (
              <Badge variant="secondary" className="text-xs">
                {workItems.length} tugas
              </Badge>
            )}
          </div>
          {config.showQuickActions && (
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link href="/outbound">
                  <Plus className="h-4 w-4 mr-2" /> Picking List Baru
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link href="/opname/new">
                  <Plus className="h-4 w-4 mr-2" /> Opname Baru
                </Link>
              </Button>
            </div>
          )}
        </div>

        <div className={expandedSections.myWork ? '' : 'hidden'}>
          {loading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map(i => (
                <Card key={i} className="animate-pulse">
                  <CardContent className="pt-6">
                    <div className="h-4 bg-muted rounded w-3/4 mb-3" />
                    <div className="h-3 bg-muted rounded w-1/2 mb-2" />
                    <div className="h-3 bg-muted rounded w-1/3" />
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : hasWork ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {workItems.map(item => (
                <Card
                  key={item.id}
                  className={`relative overflow-hidden transition-all hover:shadow-lg ${
                    item.priority === 'urgent' ? 'border-red-500/30 ring-1 ring-red-500/20' :
                    item.priority === 'high' ? 'border-amber-500/30 ring-1 ring-amber-500/20' :
                    'border-slate-700'
                  }`}
                >
                  {item.priority === 'urgent' && (
                    <div className="absolute top-0 left-0 right-0 h-1 bg-red-500 animate-pulse" />
                  )}
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="p-2 bg-primary/10 rounded-lg text-primary">
                          {item.icon}
                        </span>
                        <div>
                          <h3 className="font-medium text-sm leading-tight">{item.title}</h3>
                          <p className="text-xs text-muted-foreground">{item.subtitle}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        {item.badge && (
                          <Badge variant="secondary" className="text-xs hidden sm:block">
                            {item.badge}
                          </Badge>
                        )}
                        {getPriorityBadge(item.priority)}
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <Button
                      asChild
                      className="w-full justify-between"
                      size="sm"
                    >
                      <Link href={item.href}>
                        <span>{item.actionLabel}</span>
                        <ChevronRight className="h-4 w-4 ml-2" />
                      </Link>
                    </Button>
                    {item.dueDate && (
                      <p className="text-xs text-muted-foreground mt-2 text-center">
                        Batas: {format(item.dueDate, 'd MMM HH:mm', { locale: localeId })}
                      </p>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <Card>
              <CardContent className="py-12 text-center">
                <CheckCircle2 className="h-12 w-12 text-emerald-500 mx-auto mb-4 opacity-50" />
                <h3 className="font-medium mb-1">Tidak ada pekerjaan pending</h3>
                <p className="text-sm text-muted-foreground">
                  Semua tugas sudah selesai. Luangkan waktu untuk istirahat atau cek halaman lain.
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      </section>

      {/* Insights Section (Managers/Admins only) */}
      {config.showInsights && insights.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-4">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => toggleSection('insights')}
              className="text-muted-foreground hover:text-foreground"
            >
              {expandedSections.insights ? <ChevronRight className="h-5 w-5 rotate-90" /> : <ChevronRight className="h-5 w-5" />}
            </Button>
            <h2 className="text-lg font-semibold">Ringkasan & Insight</h2>
          </div>

          <div className={expandedSections.insights ? '' : 'hidden'}>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {insights.map((insight, i) => (
                <Card key={i} className={getInsightVariant(insight.variant)}>
                  <CardContent className="pt-6">
                    <div className="flex items-start justify-between">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-muted-foreground mb-1">{insight.title}</p>
                        <p className="text-2xl font-bold tracking-tight">{insight.value}</p>
                        <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                          {insight.trend === 'up' && <TrendingUp className="h-3 w-3 text-red-400" />}
                          {insight.trend === 'down' && <TrendingUp className="h-3 w-3 text-emerald-400 rotate-180" />}
                          {insight.trend === 'neutral' && <CheckCircle2 className="h-3 w-3 text-emerald-400" />}
                          <span>{insight.subtitle}</span>
                        </p>
                      </div>
                      <span className="p-2 bg-primary/10 rounded-lg text-primary">
                        {insight.icon}
                      </span>
                    </div>
                    {insight.href && insight.actionLabel && (
                      <Button
                        asChild
                        variant="ghost"
                        size="sm"
                        className="mt-4 w-full justify-start text-xs"
                      >
                        <Link href={insight.href}>
                          {insight.actionLabel} <ChevronRight className="h-3 w-3 ml-1" />
                        </Link>
                      </Button>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Quick Actions Section */}
      {config.showQuickActions && (
        <section>
          <div className="flex items-center justify-between mb-4">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => toggleSection('quickActions')}
              className="text-muted-foreground hover:text-foreground"
            >
              {expandedSections.quickActions ? <ChevronRight className="h-5 w-5 rotate-90" /> : <ChevronRight className="h-5 w-5" />}
            </Button>
            <h2 className="text-lg font-semibold">Aksi Cepat</h2>
          </div>

          <div className={expandedSections.quickActions ? '' : 'hidden'}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Button
                asChild
                variant="outline"
                className="h-24 flex-col items-start justify-center gap-3 text-left p-4 hover:bg-primary/5 border-primary/20"
              >
                <Link href="/outbound">
                  <div className="flex items-center gap-2">
                    <PackageSearch className="h-6 w-6 text-primary" />
                    <span className="font-medium">Picking List Baru</span>
                  </div>
                  <p className="text-xs text-muted-foreground">Buat daftar pengambilan barang</p>
                </Link>
              </Button>

              <Button
                asChild
                variant="outline"
                className="h-24 flex-col items-start justify-center gap-3 text-left p-4 hover:bg-primary/5 border-primary/20"
              >
                <Link href="/opname/new">
                  <div className="flex items-center gap-2">
                    <ClipboardList className="h-6 w-6 text-amber-500" />
                    <span className="font-medium">Opname Baru</span>
                  </div>
                  <p className="text-xs text-muted-foreground">Mulai pencacahan stok fisik</p>
                </Link>
              </Button>

              <Button
                asChild
                variant="outline"
                className="h-24 flex-col items-start justify-center gap-3 text-left p-4 hover:bg-primary/5 border-primary/20"
              >
                <Link href="/inbound/new">
                  <div className="flex items-center gap-2">
                    <Warehouse className="h-6 w-6 text-emerald-500" />
                    <span className="font-medium">Terima Barang</span>
                  </div>
                  <p className="text-xs text-muted-foreground">Proses penerimaan inbound</p>
                </Link>
              </Button>

              <Button
                asChild
                variant="outline"
                className="h-24 flex-col items-start justify-center gap-3 text-left p-4 hover:bg-primary/5 border-primary/20"
              >
                <Link href="/calculator">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="h-6 w-6 text-sky-500" />
                    <span className="font-medium">Kalkulator DOI/ROP</span>
                  </div>
                  <p className="text-xs text-muted-foreground">Hitung ulang parameter inventory</p>
                </Link>
              </Button>

              {role === 'manager' || role === 'super-admin' ? (
                <>
                  <Button
                    asChild
                    variant="outline"
                    className="h-24 flex-col items-start justify-center gap-3 text-left p-4 hover:bg-primary/5 border-primary/20"
                  >
                    <Link href="/replenishment">
                      <div className="flex items-center gap-2">
                        <TrendingUp className="h-6 w-6 text-red-500" />
                        <span className="font-medium">Restok Otomatis</span>
                      </div>
                      <p className="text-xs text-muted-foreground">Lihat & buat PO untuk SKU di bawah ROP</p>
                    </Link>
                  </Button>

                  <Button
                    asChild
                    variant="outline"
                    className="h-24 flex-col items-start justify-center gap-3 text-left p-4 hover:bg-primary/5 border-primary/20"
                  >
                    <Link href="/warehouse-optimization">
                      <div className="flex items-center gap-2">
                        <FileSpreadsheet className="h-6 w-6 text-purple-500" />
                        <span className="font-medium">Master SKU</span>
                      </div>
                      <p className="text-xs text-muted-foreground">Kelola data master & import Excel</p>
                    </Link>
                  </Button>

                  <Button
                    asChild
                    variant="outline"
                    className="h-24 flex-col items-start justify-center gap-3 text-left p-4 hover:bg-primary/5 border-primary/20"
                  >
                    <Link href="/analytics">
                      <div className="flex items-center gap-2">
                        <BarChart3 className="h-6 w-6 text-blue-500" />
                        <span className="font-medium">Analisis Lanjutan</span>
                      </div>
                      <p className="text-xs text-muted-foreground">Dashboard turnover, ABC, forecasting</p>
                    </Link>
                  </Button>

                  <Button
                    asChild
                    variant="outline"
                    className="h-24 flex-col items-start justify-center gap-3 text-left p-4 hover:bg-primary/5 border-primary/20"
                  >
                    <Link href="/audit">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="h-6 w-6 text-orange-500" />
                        <span className="font-medium">Audit & SOX</span>
                      </div>
                      <p className="text-xs text-muted-foreground">Log audit & rekonsiliasi nilai</p>
                    </Link>
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    asChild
                    variant="outline"
                    className="h-24 flex-col items-start justify-center gap-3 text-left p-4 hover:bg-primary/5 border-primary/20"
                  >
                    <Link href="/replenishment">
                      <div className="flex items-center gap-2">
                        <TrendingUp className="h-6 w-6 text-red-500" />
                        <span className="font-medium">Daftar Restok</span>
                      </div>
                      <p className="text-xs text-muted-foreground">Lihat SKU yang perlu direstok</p>
                    </Link>
                  </Button>

                  <Button
                    asChild
                    variant="outline"
                    className="h-24 flex-col items-start justify-center gap-3 text-left p-4 hover:bg-primary/5 border-primary/20"
                  >
                    <Link href="/reports">
                      <div className="flex items-center gap-2">
                        <BarChart3 className="h-6 w-6 text-blue-500" />
                        <span className="font-medium">Laporan Stok</span>
                      </div>
                      <p className="text-xs text-muted-foreground">Valuasi, slow moving, velocity</p>
                    </Link>
                  </Button>

                  <Button
                    asChild
                    variant="outline"
                    className="h-24 flex-col items-start justify-center gap-3 text-left p-4 hover:bg-primary/5 border-primary/20"
                  >
                    <Link href="/labels">
                      <div className="flex items-center gap-2">
                        <FileSpreadsheet className="h-6 w-6 text-purple-500" />
                        <span className="font-medium">Label Rak</span>
                      </div>
                      <p className="text-xs text-muted-foreground">Cetak label lokasi stok</p>
                    </Link>
                  </Button>
                </>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Footer - System Status */}
      <Separator className="my-6" />
      <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-muted-foreground">
        <span>AYODONG • PT. Bangor SCM</span>
        <span className="flex items-center gap-1">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
          </span>
          Sistem Online
        </span>
      </div>
    </div>
  );
}