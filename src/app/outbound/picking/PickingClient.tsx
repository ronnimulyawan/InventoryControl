'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  ClipboardList,
  Loader2,
  AlertTriangle,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Globe,
  CheckCircle2,
  Layers,
  Search,
} from 'lucide-react';
import { ENTITY_COLORS } from '@/lib/constants';
import { useEntity } from '@/hooks/useEntity';
import { useNativeApp } from '@/hooks/useNativeApp';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { redirectToLoginIfUnauthorized } from '@/lib/client-auth';

interface PickingItem {
  skuName: string;
  rackId: string;
  qty: number;
  expiredDate: string;
  status: string;
  zone?: string;
  sequence?: number;
}

interface PickingTransaction {
  pickingListNo: string;
  roNumber: string;
  customer: string;
  doNumber: string;
  outletNama: string;
  cluster: string;
  entitas: string;
  status: string;
  date: string;
  items: PickingItem[];
  totalItems: number;
  totalQty: number;
}

export default function PickingClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isNativeApp = useNativeApp();
  const { entity } = useEntity();

  const [lists, setLists] = useState<PickingTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [expandedPl, setExpandedPl] = useState<string | null>(null);

  const [checklist, setChecklist] = useState<any>(null);
  const [checkLoading, setCheckLoading] = useState(false);
  const [pickingLoadInput, setPickingLoadInput] = useState('');
  const [packingBusy, setPackingBusy] = useState(false);
  const [packingDone, setPackingDone] = useState<string | null>(null);

  const entityLabel = entity === 'ALL' ? 'Semua Entitas' : entity;

  const fetchLists = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const res = await fetch(`/api/outbound/history?ent=${encodeURIComponent(entity)}`, {
        cache: 'no-store',
      });
      if (redirectToLoginIfUnauthorized(res)) return;
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Gagal memuat picking list');
      setLists(Array.isArray(json.transactions) ? json.transactions : []);
      if (silent) setError(null);
    } catch (e) {
      if (!silent) {
        setError(e instanceof Error ? e.message : 'Gagal memuat picking list');
        setLists([]);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [entity]);

  useEffect(() => {
    fetchLists();
  }, [fetchLists]);

  const loadChecklist = useCallback(async (pickingListNo: string, silent = false) => {
    if (!pickingListNo.trim()) return;
    if (!silent) {
      setCheckLoading(true);
      setError(null);
    }
    try {
      const res = await fetch(
        `/api/outbound/picking/${encodeURIComponent(pickingListNo.trim())}/check`,
        { cache: 'no-store' }
      );
      if (redirectToLoginIfUnauthorized(res)) return;
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal memuat checklist picking');
      setChecklist(data);
      if (!silent) {
        setPackingDone(null);
        setError(null);
      }
    } catch (e: any) {
      if (!silent) setError(e.message || 'Gagal memuat checklist picking');
    } finally {
      if (!silent) setCheckLoading(false);
    }
  }, []);

  // Sinkron realtime daftar picking & checklist yang sedang terbuka.
  useRealtimeSync(async () => {
    await fetchLists(true);
    if (checklist?.pickingListNo && !checkLoading && !packingBusy) {
      await loadChecklist(checklist.pickingListNo, true);
    }
  }, { intervalMs: 2500 });

  useEffect(() => {
    const pickingParam = searchParams.get('picking');
    if (pickingParam) {
      setPickingLoadInput(pickingParam);
      loadChecklist(pickingParam);
    }
  }, [searchParams, loadChecklist]);

  function openChecklistFor(pickingListNo: string) {
    setPickingLoadInput(pickingListNo);
    loadChecklist(pickingListNo);
    setTimeout(() => {
      document.getElementById('picking-checklist')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 300);
  }

  async function toggleCheck(itemId: string, picked: boolean) {
    if (!checklist) return;
    try {
      const res = await fetch(
        `/api/outbound/picking/${encodeURIComponent(checklist.pickingListNo)}/check`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ itemId, picked }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan centang');
      setChecklist(data);
    } catch (e: any) {
      setError(e.message || 'Gagal menyimpan centang');
    }
  }

  async function handleGeneratePacking() {
    if (!checklist) return;
    const pickedCount = checklist.items.filter((i: any) => i.picked).length;
    if (pickedCount === 0) {
      setError('Centang dulu item yang sudah berhasil disiapkan.');
      return;
    }
    if (
      pickedCount < checklist.items.length &&
      !window.confirm(
        `${pickedCount} dari ${checklist.items.length} item dicentang. Item yang belum dicentang TIDAK masuk packing list. Lanjutkan generate?`
      )
    ) {
      return;
    }
    setPackingBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/packing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pickingListNo: checklist.pickingListNo }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal generate packing list');
      setPackingDone(data.packingNumber);
      setSuccess(`Packing List ${data.packingNumber} berhasil dibuat. Membuka halaman Packing List...`);
      loadChecklist(checklist.pickingListNo);
      setTimeout(() => router.push('/outbound/packing'), 1200);
    } catch (e: any) {
      setError(e.message || 'Gagal generate packing list');
    } finally {
      setPackingBusy(false);
    }
  }

  const q = search.trim().toLowerCase();
  const filteredLists = q
    ? lists.filter((pl) =>
        [pl.cluster, pl.pickingListNo, pl.outletNama, pl.customer, pl.roNumber, pl.doNumber, pl.entitas]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))
      )
    : lists;

  // Kelompokkan picking list per nama cluster.
  const clusterGroups = (() => {
    const map = new Map<string, PickingTransaction[]>();
    for (const pl of filteredLists) {
      const key = (pl.cluster || '').trim() || 'Tanpa Cluster';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(pl);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  })();

  return (
    <div className="p-6 space-y-6 max-w-[1600px] mx-auto">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <ClipboardList className="h-6 w-6 text-primary" /> Picking
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Daftar picking list dikelompokkan berdasarkan nama cluster.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${ENTITY_COLORS[entity].badge}`}>
            <Globe className="h-3 w-3" /> {entityLabel}
          </span>
          <Button variant="outline" size="sm" onClick={() => fetchLists()} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Segarkan
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3 rounded-lg border border-destructive/20 bg-destructive/10 text-destructive text-sm">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" /> {error}
        </div>
      )}
      {success && (
        <div className="flex items-center gap-2 p-3 rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-emerald-600 text-sm">
          <CheckCircle2 className="h-4 w-4 flex-shrink-0" /> {success}
        </div>
      )}

      {/* Muat checklist manual */}
      <Card>
        <CardContent className="p-4 flex gap-2 flex-wrap items-end">
          <div className="space-y-1 flex-1 min-w-[220px]">
            <Label className="text-xs">Checklist Picker — Nomor Picking List</Label>
            <Input
              placeholder="PL-261213-123456"
              value={pickingLoadInput}
              onChange={(e) => setPickingLoadInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadChecklist(pickingLoadInput)}
            />
          </div>
          <Button onClick={() => loadChecklist(pickingLoadInput)} disabled={checkLoading} className="gap-1.5">
            {checkLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Muat Checklist
          </Button>
        </CardContent>
      </Card>

      {/* Pencarian */}
      <div className="relative max-w-sm">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Cari cluster / no picking / outlet..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-8"
        />
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      ) : clusterGroups.length === 0 ? (
        <Card>
          <CardContent className="text-center py-12 text-sm text-muted-foreground">
            Belum ada picking list untuk entitas ini.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-5">
          {clusterGroups.map(([clusterName, group]) => {
            const totalQty = group.reduce((s, g) => s + (g.totalQty || 0), 0);
            const totalItems = group.reduce((s, g) => s + (g.totalItems || g.items?.length || 0), 0);
            return (
              <Card key={clusterName} className="overflow-hidden">
                <CardHeader className="pb-3 border-b border-border bg-muted/20">
                  <CardTitle className="text-base flex items-center justify-between gap-2 flex-wrap">
                    <span className="flex items-center gap-2">
                      <Layers className="h-4 w-4 text-primary" />
                      <span className="font-bold">Cluster: {clusterName}</span>
                    </span>
                    <span className="text-xs font-normal text-muted-foreground">
                      {group.length} picking list · {totalItems} item · {totalQty} qty
                    </span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  {isNativeApp ? (
                    <div className="p-3 space-y-2.5">
                      {group.map((pl) => {
                        const isOpen = expandedPl === pl.pickingListNo;
                        const items = pl.items || [];
                        return (
                          <div key={pl.pickingListNo} className="rounded-xl border border-border bg-card/70 overflow-hidden">
                            <div
                              className="p-3 cursor-pointer active:bg-accent/40"
                              onClick={() => setExpandedPl(isOpen ? null : pl.pickingListNo)}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="font-mono text-sm font-semibold break-all">{pl.pickingListNo}</p>
                                  {(pl.outletNama || pl.customer || pl.roNumber) && (
                                    <p className="mt-0.5 text-xs text-muted-foreground break-words">
                                      {pl.outletNama || pl.customer || '-'}
                                      {pl.roNumber ? ` · RO ${pl.roNumber}` : ''}
                                    </p>
                                  )}
                                </div>
                                <span className={`shrink-0 inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold border ${pl.status === 'CONFIRMED' ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-amber-500/15 text-amber-300 border-amber-500/30'}`}>
                                  {pl.status || '-'}
                                </span>
                              </div>
                              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                <span>Entitas: <b className="text-foreground">{pl.entitas || '-'}</b></span>
                                <span><b className="text-foreground">{pl.totalItems ?? items.length}</b> item</span>
                                <span><b className="text-foreground">{pl.totalQty ?? 0}</b> qty</span>
                              </div>
                              <div className="mt-2.5 flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary">
                                  {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                                  {isOpen ? 'Sembunyikan item' : 'Lihat semua item'}
                                </span>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openChecklistFor(pl.pickingListNo);
                                  }}
                                >
                                  Checklist
                                </Button>
                              </div>
                            </div>
                            {isOpen && (
                              <div className="border-t border-border bg-muted/20 p-3 space-y-2">
                                {items.length === 0 ? (
                                  <p className="text-sm text-muted-foreground">Tidak ada item pada picking list ini.</p>
                                ) : (
                                  items.map((it, idx) => (
                                    <div key={idx} className="flex items-start justify-between gap-3 rounded-lg border border-border bg-background/50 px-3 py-2">
                                      <div className="min-w-0 flex-1">
                                        <p className="text-sm font-semibold leading-snug break-words">
                                          {it.sequence ? `#${it.sequence} · ` : ''}{it.skuName}
                                        </p>
                                        <p className="mt-0.5 text-xs text-muted-foreground break-words">
                                          Rak <b className="font-mono text-foreground">{it.rackId}</b>
                                          {it.zone ? ` (${it.zone})` : ''} · Exp {it.expiredDate || '-'} · {it.status || '-'}
                                        </p>
                                      </div>
                                      <span className="shrink-0 rounded-lg border border-primary/30 bg-primary/15 px-2 py-0.5 text-sm font-bold text-primary">
                                        {it.qty}
                                      </span>
                                    </div>
                                  ))
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>No Picking List</TableHead>
                            <TableHead>Outlet / RO</TableHead>
                            <TableHead className="text-center">Entitas</TableHead>
                            <TableHead>Tanggal</TableHead>
                            <TableHead className="text-right">Item</TableHead>
                            <TableHead className="text-right">Total Qty</TableHead>
                            <TableHead className="text-center">Status</TableHead>
                            <TableHead className="text-right">Aksi</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {group.map((pl) => {
                            const isOpen = expandedPl === pl.pickingListNo;
                            const items = pl.items || [];
                            return (
                              <FragmentRow
                                key={pl.pickingListNo}
                                pl={pl}
                                isOpen={isOpen}
                                items={items}
                                onToggle={() => setExpandedPl(isOpen ? null : pl.pickingListNo)}
                                onChecklist={() => openChecklistFor(pl.pickingListNo)}
                              />
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Checklist Picker */}
      {checklist && (
        <Card id="picking-checklist" className="border-primary/30">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center justify-between flex-wrap gap-2">
              <span>Checklist Picker — <span className="font-mono">{checklist.cluster || checklist.pickingListNo}</span></span>
              <span className="text-sm font-normal text-muted-foreground">
                {checklist.items.filter((i: any) => i.picked).length} dari {checklist.items.length} item disiapkan
              </span>
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              {checklist.outletNama
                ? `Outlet: ${checklist.outletNama}`
                : checklist.customer
                  ? `Customer: ${checklist.customer}`
                  : 'Picking umum'}
              {checklist.cluster ? ` • Picking ${checklist.pickingListNo}` : ''}
              {checklist.doNumber ? ` • DO ${checklist.doNumber}` : ''} • Status picking: {checklist.headerStatus}
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-center">Sudah Disiapkan</TableHead>
                    <TableHead>Seq</TableHead>
                    <TableHead>Rak</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead className="text-right">Qty Pick</TableHead>
                    <TableHead>Kedaluwarsa</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {checklist.items.map((item: any) => (
                    <TableRow key={item.itemId} className={item.picked ? 'bg-emerald-500/10' : ''}>
                      <TableCell className="text-center">
                        <input
                          type="checkbox"
                          className="h-5 w-5 accent-primary cursor-pointer"
                          checked={!!item.picked}
                          disabled={packingBusy || checklist.headerStatus === 'CONFIRMED'}
                          onChange={(e) => toggleCheck(item.itemId, e.target.checked)}
                          aria-label={`Tandai ${item.skuName} sudah disiapkan`}
                        />
                      </TableCell>
                      <TableCell className="font-mono">{item.sequence || '-'}</TableCell>
                      <TableCell className="font-medium">{item.rackId}</TableCell>
                      <TableCell>
                        {item.skuName} <span className="text-muted-foreground text-xs">({item.satuan})</span>
                      </TableCell>
                      <TableCell className="text-right font-bold">{item.qtyAllocated}</TableCell>
                      <TableCell>{item.expiredDate || '-'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {packingDone && (
              <div className="flex items-center gap-2 p-3 rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-emerald-600 text-sm">
                <CheckCircle2 className="h-4 w-4" />
                Packing List {packingDone} berhasil dibuat.
                <a href="/outbound/packing" className="underline font-medium">Buka Packing List</a>
              </div>
            )}
            <Button
              onClick={handleGeneratePacking}
              disabled={packingBusy || checklist.headerStatus === 'CONFIRMED'}
              className="gap-2 font-semibold w-full sm:w-auto"
            >
              {packingBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              {checklist.headerStatus === 'CONFIRMED' ? 'Packing List Sudah Dibuat' : 'Generate Packing List'}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function FragmentRow({
  pl,
  isOpen,
  items,
  onToggle,
  onChecklist,
}: {
  pl: PickingTransaction;
  isOpen: boolean;
  items: PickingItem[];
  onToggle: () => void;
  onChecklist: () => void;
}) {
  const [open, setOpen] = useState(isOpen);
  useEffect(() => setOpen(isOpen), [isOpen]);
  return (
    <>
      <TableRow className="hover:bg-muted/40 cursor-pointer" onClick={onToggle}>
        <TableCell className="text-sm font-mono font-semibold">
          <span className="inline-flex items-center gap-1.5">
            {open ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
            {pl.pickingListNo}
          </span>
        </TableCell>
        <TableCell className="text-sm">
          <span className="font-medium">{pl.outletNama || pl.customer || '-'}</span>
          {pl.roNumber && <span className="block text-xs text-muted-foreground">RO {pl.roNumber}</span>}
        </TableCell>
        <TableCell className="text-center text-sm">{pl.entitas || '-'}</TableCell>
        <TableCell className="text-sm whitespace-nowrap">
          {pl.date
            ? new Date(pl.date).toLocaleString('id-ID', {
                day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
              })
            : '-'}
        </TableCell>
        <TableCell className="text-right text-sm">{pl.totalItems ?? items.length}</TableCell>
        <TableCell className="text-right text-sm font-semibold">{pl.totalQty ?? 0}</TableCell>
        <TableCell className="text-center">
          <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold border ${pl.status === 'CONFIRMED' ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-amber-500/15 text-amber-300 border-amber-500/30'}`}>
            {pl.status || '-'}
          </span>
        </TableCell>
        <TableCell className="text-right">
          <Button
            size="sm"
            variant="outline"
            onClick={(e) => {
              e.stopPropagation();
              onChecklist();
            }}
          >
            Checklist
          </Button>
        </TableCell>
      </TableRow>
      {open && (
        <TableRow className="bg-muted/20 hover:bg-muted/20">
          <TableCell colSpan={8} className="p-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Semua Item Picking ({items.length} item · total {pl.totalQty ?? 0} qty)
              </p>
              {items.length === 0 ? (
                <p className="text-sm text-muted-foreground">Tidak ada item pada picking list ini.</p>
              ) : (
                <div className="grid gap-2">
                  {items.map((it, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background/40 px-3 py-2 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium truncate">
                          {it.sequence ? `#${it.sequence} · ` : ''}{it.skuName}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Rak {it.rackId}{it.zone ? ` (${it.zone})` : ''} · Exp {it.expiredDate || '-'} · {it.status || '-'}
                        </p>
                      </div>
                      <span className="font-bold whitespace-nowrap">{it.qty} qty</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}
