'use client';

import { useState, useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Settings2, ChevronUp, ChevronDown, RotateCcw, Save, Loader2, AlertTriangle } from 'lucide-react';

interface MenuCustomization {
  sectionLabels: Record<string, string>;
  itemLabels: Record<string, string>;
  sectionOrder: string[];
  itemOrders: Record<string, string[]>;
}

const DEFAULT_SECTIONS = [
  { key: 'utama', label: 'Utama', items: [
    { href: '/', label: 'Dashboard' },
    { href: '/replenishment', label: 'Pusat Tindakan' },
  ]},
  { key: 'purchasing', label: 'Purchasing', items: [
    { href: '/purchasing', label: 'Purchasing' },
  ]},
  { key: 'operasional', label: 'Operasional Gudang', items: [
    { href: '/inbound', label: 'Inbound' },
    { href: '/inbound/staging', label: 'Staging Inbound' },
    { href: '/inventory', label: 'Inventory' },
    { href: '/qty-stock-actual', label: 'Qty Stock Actual' },
    { href: '/opname', label: 'Stock Opname' },
    { href: '/labels', label: 'Label Rak & QR' },
  ]},
  { key: 'outbound', label: 'Outbound', items: [
    { href: '/outbound', label: 'Picking List Generator' },
    { href: '/outbound/picking', label: 'Picking' },
    { href: '/outbound/request-order', label: 'Request Order' },
    { href: '/outbound/log', label: 'Log Outbound Activity' },
  ]},
  { key: 'order-outlet', label: 'Order Outlet', items: [
    { href: '/order-outlet', label: 'Order Outlet' },
  ]},
  { key: 'analisis', label: 'Analisis & Laporan', items: [
    { href: '/reports', label: 'Report' },
    { href: '/calculator', label: 'Kalkulator Persediaan' },
    { href: '/analytics', label: 'Analisis Lanjutan' },
  ]},
  { key: 'pengaturan', label: 'Pengaturan & Kepatuhan', items: [
    { href: '/calculator-settings', label: 'Pengaturan Kalkulator' },
    { href: '/master-data', label: 'Master Data' },
    { href: '/rack-settings', label: 'Pengaturan Rak' },
    { href: '/product-detail', label: 'Info Product' },
    { href: '/warehouse-optimization', label: 'Optimalisasi Gudang' },
    { href: '/audit', label: 'Audit' },
    { href: '/users', label: 'Manajemen Pengguna' },
    { href: 'https://github.com/ronnimulyawan/InventoryControl/releases/latest/download/AYODONG.apk', label: 'Download APK AYODONG' },
  ]},
];

const STORAGE_KEY = 'menuCustomization';

function loadCustomization(): MenuCustomization {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {
    sectionLabels: {},
    itemLabels: {},
    sectionOrder: DEFAULT_SECTIONS.map(s => s.key),
    itemOrders: {},
  };
}

export default function MenuSettingsClient() {
  const { data: session } = useSession();
  const role = (session?.user as any)?.role as string | undefined;
  const isSuperAdmin = role === 'super-admin';

  const [custom, setCustom] = useState<MenuCustomization>(() => loadCustomization());
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (role !== undefined && !isSuperAdmin) {
    return (
      <div className="p-6">
        <p className="text-muted-foreground">Hanya Super Admin yang dapat membuka halaman ini.</p>
      </div>
    );
  }

  const sectionsInOrder = custom.sectionOrder
    .map(key => DEFAULT_SECTIONS.find(s => s.key === key))
    .filter(Boolean) as typeof DEFAULT_SECTIONS;

  function getSectionLabel(key: string, defaultLabel: string) {
    return custom!.sectionLabels[key] || defaultLabel;
  }

  function getItemLabel(href: string, defaultLabel: string) {
    return custom!.itemLabels[href] || defaultLabel;
  }

  function getItemsInOrder(sectionKey: string) {
    const section = DEFAULT_SECTIONS.find(s => s.key === sectionKey)!;
    const order = custom!.itemOrders[sectionKey] || section.items.map(i => i.href);
    const ordered = order.map(href => section.items.find(i => i.href === href)).filter(Boolean) as typeof section.items;
    // Append any items not in order list
    const missing = section.items.filter(i => !order.includes(i.href));
    return [...ordered, ...missing];
  }

  function moveSection(index: number, dir: -1 | 1) {
    const order = [...custom!.sectionOrder];
    const target = index + dir;
    if (target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target], order[index]];
    setCustom({ ...custom!, sectionOrder: order });
  }

  function moveItem(sectionKey: string, index: number, dir: -1 | 1) {
    const items = getItemsInOrder(sectionKey);
    const order = items.map(i => i.href);
    const target = index + dir;
    if (target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target], order[index]];
    setCustom({
      ...custom!,
      itemOrders: { ...custom!.itemOrders, [sectionKey]: order },
    });
  }

  function handleSave() {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(custom));
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (e) {
      setError('Gagal menyimpan pengaturan. Browser mungkin menolak penyimpanan lokal.');
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    if (!window.confirm('Reset semua pengaturan menu ke default?')) return;
    localStorage.removeItem(STORAGE_KEY);
    setCustom({
      sectionLabels: {},
      itemLabels: {},
      sectionOrder: DEFAULT_SECTIONS.map(s => s.key),
      itemOrders: {},
    });
  }

  return (
    <div className="p-6 space-y-6 max-w-[900px] mx-auto">
      <div className="flex items-center justify-between flex-wrap gap-2 sticky top-0 bg-background/95 backdrop-blur-sm z-10 py-2 -mx-2 px-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Settings2 className="h-6 w-6 text-primary" /> Pengaturan Menu
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Ganti nama menu dan ubah susunan menu sidebar. Perubahan berlaku untuk browser ini setelah disimpan.
          </p>
        </div>
        <div className="flex gap-2">
          <Button onClick={handleSave} disabled={saving} className="gap-2">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Simpan Pengaturan
          </Button>
          <Button variant="outline" onClick={handleReset} className="gap-2">
            <RotateCcw className="h-4 w-4" /> Reset ke Default
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3 bg-destructive/10 border border-destructive/20 text-destructive rounded-lg text-sm">
          <AlertTriangle className="h-4 w-4" /> {error}
        </div>
      )}

      {saved && (
        <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 rounded-lg text-sm">
          Pengaturan menu tersimpan. Muat ulang halaman untuk melihat perubahan di sidebar.
        </div>
      )}

      <div className="space-y-4">
        {sectionsInOrder.map((section, sIdx) => (
          <Card key={section.key}>
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex flex-col gap-0.5">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    disabled={sIdx === 0}
                    onClick={() => moveSection(sIdx, -1)}
                    aria-label="Pindah grup ke atas"
                  >
                    <ChevronUp className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    disabled={sIdx === sectionsInOrder.length - 1}
                    onClick={() => moveSection(sIdx, 1)}
                    aria-label="Pindah grup ke bawah"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </Button>
                </div>
                <div className="flex-1 min-w-[200px]">
                  <Label className="text-xs text-muted-foreground">Nama Grup</Label>
                  <Input
                    value={getSectionLabel(section.key, section.label)}
                    onChange={(e) =>
                      setCustom({
                        ...custom!,
                        sectionLabels: { ...custom!.sectionLabels, [section.key]: e.target.value },
                      })
                    }
                    placeholder={section.label}
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              {getItemsInOrder(section.key).map((item, iIdx) => (
                <div key={item.href} className="flex items-center gap-2">
                  <div className="flex flex-col gap-0.5">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-5 w-5"
                      disabled={iIdx === 0}
                      onClick={() => moveItem(section.key, iIdx, -1)}
                      aria-label="Pindah menu ke atas"
                    >
                      <ChevronUp className="h-3 w-3" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-5 w-5"
                      disabled={iIdx === getItemsInOrder(section.key).length - 1}
                      onClick={() => moveItem(section.key, iIdx, 1)}
                      aria-label="Pindah menu ke bawah"
                    >
                      <ChevronDown className="h-3 w-3" />
                    </Button>
                  </div>
                  <div className="w-40 text-xs font-mono text-muted-foreground truncate" title={item.href}>
                    {item.href}
                  </div>
                  <div className="flex-1">
                    <Input
                      value={getItemLabel(item.href, item.label)}
                      onChange={(e) =>
                        setCustom({
                          ...custom!,
                          itemLabels: { ...custom!.itemLabels, [item.href]: e.target.value },
                        })
                      }
                      placeholder={item.label}
                    />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
