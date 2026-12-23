'use client';

import { useState, useEffect, useCallback, useMemo, Suspense } from 'react';
import { useEntity } from '@/hooks/useEntity';
import { useNativeApp } from '@/hooks/useNativeApp';
import { useSession } from 'next-auth/react';
import { downloadFromEndpoint } from '@/lib/download';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { jakartaDateKey } from '@/lib/opname-daily';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  Package,
  RefreshCw,
  Search,
  CalendarDays,
  AlertTriangle,
  Info,
  Download,
  Upload,
  Loader2,
  Boxes,
  ArrowRightLeft,
  Check,
  Globe,
  Trash2,
  Pencil,
} from 'lucide-react';
import { format } from 'date-fns';
import { id } from 'date-fns/locale';

interface StockLot {
  skuId: string;
  skuName: string;
  entitas: string;
  rackId: string;
  qty: number;
  expiredDate: string;
  daysToExpiry: number;
}

interface StockResponse {
  entity: string;
  asOf: string;
  lots: StockLot[];
  totals: {
    lotCount: number;
    totalQty: number;
    skuCount: number;
  };
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatDateLong(isoDate: string): string {
  if (!isoDate || isoDate === '-') return '-';
  const d = new Date(isoDate + 'T00:00:00');
  if (isNaN(d.getTime())) return isoDate;
  return format(d, 'dd MMM yyyy', { locale: id });
}

// Urutan zona rak tujuan transfer: Racking → Floor → Container → Freezer.
const TRANSFER_ZONE_ORDER: Record<string, number> = {
  RACKING: 1,
  FLOOR: 2,
  CONTAINER: 3,
  FREEZER: 4,
};

function InventoryContent() {
  const [data, setData] = useState<StockResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Entity follows the global sidebar selector (no per-page chooser).
  const { entity: entityFilter } = useEntity();
  const { data: session } = useSession();
  const isNativeApp = useNativeApp();
  const role = (session?.user as any)?.role as string | undefined;
  const isSuperAdmin = role === 'super-admin';
  const canTransfer = isSuperAdmin || role === 'operator' || role === 'packing-checker';
  const [asOfDate, setAsOfDate] = useState(todayStr());
  const [search, setSearch] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Import state
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importResult, setImportResult] = useState<{
    imported: number;
    adjusted: number;
    racksCreated?: number;
    errors: Array<{ row: number; sku: string; reason: string }>;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Selection state (checkbox per baris + pilih semua)
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [bulkTargets, setBulkTargets] = useState<StockLot[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleteLoading, setBulkDeleteLoading] = useState(false);
  const [bulkDeleteError, setBulkDeleteError] = useState<string | null>(null);
  const [bulkDeleteDone, setBulkDeleteDone] = useState<number | null>(null);

  const fetchData = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const params = new URLSearchParams({ ent: entityFilter, asOf: asOfDate });
      const res = await fetch(`/api/inventory/stock?${params.toString()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Gagal memuat stok gudang');
      const json = await res.json();
      setData(json);
      if (!silent) setSelectedKeys(new Set());
    } catch (e) {
      if (!silent) setError(e instanceof Error ? e.message : 'Gagal memuat stok gudang');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [entityFilter, asOfDate]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Sinkron realtime stok antara sistem & aplikasi Android.
  useRealtimeSync(() => fetchData(true), { intervalMs: 2500 });

  const lots = useMemo(() => {
    const rows = data?.lots ?? [];
    if (!search) return rows;
    const q = search.toLowerCase();
    return rows.filter(
      (r) =>
        r.skuName.toLowerCase().includes(q) ||
        r.rackId.toLowerCase().includes(q)
    );
  }, [data, search]);

  // --- Selection helpers (checkbox + pilih semua) ---
  const lotKey = (lot: StockLot) => `${lot.skuName}|${lot.rackId}|${lot.expiredDate}`;
  const visibleKeys = lots.map(lotKey);
  const allVisibleSelected =
    visibleKeys.length > 0 && visibleKeys.every((k) => selectedKeys.has(k));
  const someVisibleSelected =
    !allVisibleSelected && visibleKeys.some((k) => selectedKeys.has(k));
  const selectedLots = lots.filter((l) => selectedKeys.has(lotKey(l)));

  const toggleSelectLot = (lot: StockLot) => {
    const k = lotKey(lot);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allVisibleSelected) setSelectedKeys(new Set());
    else setSelectedKeys(new Set(visibleKeys));
  };

  const openBulkDelete = () => {
    setBulkTargets(selectedLots);
    setBulkDeleteError(null);
    setBulkDeleteDone(null);
    setBulkDeleteOpen(true);
  };

  const handleBulkDelete = async () => {
    if (!bulkTargets.length) return;
    setBulkDeleteLoading(true);
    setBulkDeleteError(null);
    setBulkDeleteDone(null);
    let ok = 0;
    const errors: string[] = [];
    for (const lot of bulkTargets) {
      try {
        const res = await fetch('/api/inventory/delete-lot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            skuName: lot.skuName,
            rackId: lot.rackId,
            expiredDate: lot.expiredDate,
            entitas: lot.entitas,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Gagal menghapus lot');
        ok++;
      } catch (e) {
        errors.push(
          `${lot.skuName} (${lot.rackId}): ${
            e instanceof Error ? e.message : 'gagal menghapus'
          }`
        );
      }
    }
    setBulkDeleteLoading(false);
    setBulkDeleteDone(ok);
    if (errors.length) {
      setBulkDeleteError(
        errors.slice(0, 5).join(' ') +
          (errors.length > 5 ? ` ...dan ${errors.length - 5} lot lainnya gagal.` : '')
      );
    } else {
      setBulkDeleteOpen(false);
    }
    setSelectedKeys(new Set());
    fetchData();
  };

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const params = new URLSearchParams({ ent: entityFilter, asOf: asOfDate });
      await downloadFromEndpoint(
        `/api/inventory/export?${params.toString()}`,
        `Inventory_${entityFilter}_${asOfDate}.xlsx`
      );
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'Gagal mengekspor inventory');
    } finally {
      setExporting(false);
    }
  };

  // Transfer stock state
  const [transferLot, setTransferLot] = useState<StockLot | null>(null);
  const [destRacks, setDestRacks] = useState<string[]>([]);
  const [destRackZones, setDestRackZones] = useState<Record<string, string>>({});
  const [toRackId, setToRackId] = useState('');
  const [rackSearch, setRackSearch] = useState('');
  const [rackListOpen, setRackListOpen] = useState(false);
  const [transferQty, setTransferQty] = useState('');
  const [transferLoading, setTransferLoading] = useState(false);
  const [transferRacksLoading, setTransferRacksLoading] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [transferSuccess, setTransferSuccess] = useState<string | null>(null);

  const filteredRacks = useMemo(() => {
    const q = rackSearch.trim().toLowerCase();
    if (!q) return destRacks;
    return destRacks.filter((r) => r.toLowerCase().includes(q));
  }, [destRacks, rackSearch]);

  const openTransfer = async (lot: StockLot) => {
    setTransferLot(lot);
    setToRackId('');
    setRackSearch('');
    setRackListOpen(false);
    setTransferQty('');
    setTransferError(null);
    setTransferSuccess(null);
    setDestRacks([]);
    setDestRackZones({});
    setTransferRacksLoading(true);
    try {
      const res = await fetch(
        `/api/rack?action=master&ent=${encodeURIComponent(lot.entitas)}`
      );
      if (!res.ok) throw new Error('Gagal memuat daftar rak tujuan');
      const master = await res.json();
      const seen = new Set<string>();
      const racks: string[] = (master?.racks || [])
        .map((r: any) => ({
          rack: String(r.rack || '').trim(),
          jenisLokasi: String(r.locationType || r.jenisLokasi || '').trim().toUpperCase(),
        }))
        .filter((r: { rack: string }) => r.rack && r.rack.toLowerCase() !== lot.rackId.toLowerCase())
        .filter((r: { rack: string }) => {
          const key = r.rack.toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .sort(
          (
            a: { rack: string; jenisLokasi: string },
            b: { rack: string; jenisLokasi: string }
          ) => {
            const zoneA = TRANSFER_ZONE_ORDER[a.jenisLokasi] ?? 99;
            const zoneB = TRANSFER_ZONE_ORDER[b.jenisLokasi] ?? 99;
            if (zoneA !== zoneB) return zoneA - zoneB;
            return a.rack.localeCompare(b.rack, 'id', {
              numeric: true,
              sensitivity: 'base',
            });
          }
        )
        .map((r: { rack: string }) => r.rack);
      const zones: Record<string, string> = {};
      for (const r of master?.racks || []) {
        const rackId = String(r.rack || '').trim();
        if (rackId) zones[rackId] = String(r.locationType || r.jenisLokasi || '').trim().toUpperCase();
      }
      setDestRacks(racks);
      setDestRackZones(zones);
    } catch (e) {
      setTransferError(e instanceof Error ? e.message : 'Gagal memuat daftar rak tujuan');
    } finally {
      setTransferRacksLoading(false);
    }
  };

  const handleTransferSubmit = async () => {
    if (!transferLot || !toRackId) return;
    const qty = Number(transferQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setTransferError('Qty transfer harus lebih dari 0');
      return;
    }
    if (qty > transferLot.qty) {
      setTransferError(`Qty transfer melebihi stok tersedia (${transferLot.qty})`);
      return;
    }
    setTransferLoading(true);
    setTransferError(null);
    setTransferSuccess(null);
    try {
      const res = await fetch('/api/inventory/transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skuName: transferLot.skuName,
          fromRackId: transferLot.rackId,
          toRackId,
          qty,
          expiredDate: transferLot.expiredDate,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal melakukan transfer stok');
      setTransferSuccess(
        `Berhasil memindahkan ${json.qty} unit ${json.skuName} dari ${json.fromRackId} ke ${json.toRackId}.`
      );
      fetchData();
    } catch (e) {
      setTransferError(e instanceof Error ? e.message : 'Gagal melakukan transfer stok');
    } finally {
      setTransferLoading(false);
    }
  };

  // Delete lot state
  const [deleteLot, setDeleteLot] = useState<StockLot | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Detail lot + edit expired date state
  const [detailLot, setDetailLot] = useState<StockLot | null>(null);
  const [newExpiry, setNewExpiry] = useState('');
  const [expiryLoading, setExpiryLoading] = useState(false);
  const [expiryError, setExpiryError] = useState<string | null>(null);
  const [expirySuccess, setExpirySuccess] = useState<string | null>(null);

  // Menu edit kuantitas (muncul saat kolom Nama Barang diklik, khusus Super Admin)
  const [itemMenuLot, setItemMenuLot] = useState<StockLot | null>(null);
  const [editQtyLot, setEditQtyLot] = useState<StockLot | null>(null);
  const [editQtyValue, setEditQtyValue] = useState('');
  const [editQtyLoading, setEditQtyLoading] = useState(false);
  const [editQtyError, setEditQtyError] = useState<string | null>(null);
  const [qtySuccess, setQtySuccess] = useState<string | null>(null);

  const openDetail = (lot: StockLot) => {
    setDetailLot(lot);
    setNewExpiry(lot.expiredDate && lot.expiredDate !== '-' ? lot.expiredDate : '');
    setExpiryError(null);
    setExpirySuccess(null);
  };

  const handleUpdateExpiry = async () => {
    if (!detailLot) return;
    if (!newExpiry) {
      setExpiryError('Pilih tanggal kedaluwarsa baru terlebih dahulu.');
      return;
    }
    if (newExpiry === detailLot.expiredDate) {
      setExpiryError('Tanggal baru sama dengan tanggal kedaluwarsa saat ini.');
      return;
    }
    setExpiryLoading(true);
    setExpiryError(null);
    setExpirySuccess(null);
    try {
      const res = await fetch('/api/inventory/update-expiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skuName: detailLot.skuName,
          rackId: detailLot.rackId,
          oldExpiredDate: detailLot.expiredDate,
          newExpiredDate: newExpiry,
          entitas: detailLot.entitas,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengubah tanggal kedaluwarsa');
      setExpirySuccess(
        `Tanggal kedaluwarsa ${detailLot.skuName} diubah ke ${formatDateLong(newExpiry)}.`
      );
      // Perbarui lot yang sedang dilihat agar dialog langsung mencerminkan data baru
      setDetailLot({ ...detailLot, expiredDate: newExpiry });
      fetchData();
    } catch (e) {
      setExpiryError(e instanceof Error ? e.message : 'Gagal mengubah tanggal kedaluwarsa');
    } finally {
      setExpiryLoading(false);
    }
  };

  const handleDeleteLot = async () => {
    if (!deleteLot) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      const res = await fetch('/api/inventory/delete-lot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skuName: deleteLot.skuName,
          rackId: deleteLot.rackId,
          expiredDate: deleteLot.expiredDate,
          entitas: deleteLot.entitas,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus item stok');
      setDeleteLot(null);
      fetchData();
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : 'Gagal menghapus item stok');
    } finally {
      setDeleteLoading(false);
    }
  };

  const openEditQty = (lot: StockLot) => {
    setItemMenuLot(null);
    setEditQtyLot(lot);
    setEditQtyValue(String(lot.qty));
    setEditQtyError(null);
    setQtySuccess(null);
  };

  const handleUpdateQty = async () => {
    if (!editQtyLot) return;
    const raw = editQtyValue.trim();
    const newQty = Number(raw);
    if (raw === '' || !Number.isFinite(newQty) || newQty < 0) {
      setEditQtyError('Kuantitas baru harus berupa angka ≥ 0');
      return;
    }
    if (newQty === editQtyLot.qty) {
      setEditQtyError('Kuantitas baru sama dengan kuantitas saat ini.');
      return;
    }
    setEditQtyLoading(true);
    setEditQtyError(null);
    try {
      const res = await fetch('/api/inventory/update-qty', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skuName: editQtyLot.skuName,
          rackId: editQtyLot.rackId,
          expiredDate: editQtyLot.expiredDate,
          entitas: editQtyLot.entitas,
          newQty,
          asOf: asOfDate,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal mengubah kuantitas stok');
      setQtySuccess(
        `Kuantitas ${data.skuName || editQtyLot.skuName} di rak ${data.rackId || editQtyLot.rackId} diubah dari ${Number(data.qtyBefore ?? editQtyLot.qty).toLocaleString('id-ID')} menjadi ${Number(data.qtyAfter ?? newQty).toLocaleString('id-ID')}.`
      );
      setEditQtyLot(null);
      setEditQtyError(null);
      fetchData();
    } catch (e) {
      setEditQtyError(e instanceof Error ? e.message : 'Gagal mengubah kuantitas stok');
    } finally {
      setEditQtyLoading(false);
    }
  };

  const handleImport = async () => {
    if (!importFile) return;
    setImportLoading(true);
    setImportError(null);
    setImportResult(null);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      fd.append('entity', entityFilter);
      const res = await fetch('/api/inventory/import', {
        method: 'POST',
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal mengimpor inventory');
      setImportResult(json);
      fetchData();
    } catch (e) {
      setImportError(e instanceof Error ? e.message : 'Gagal mengimpor inventory');
    } finally {
      setImportLoading(false);
    }
  };

  const expClass = (lot: StockLot): string => {
    if (lot.expiredDate === '-') return 'text-muted-foreground';
    if (lot.daysToExpiry < 0) return 'text-destructive font-semibold';
    if (lot.daysToExpiry <= 30) return 'text-amber-600 font-medium';
    return 'text-foreground';
  };

  return (
    <div className="p-6 space-y-5 max-w-[1600px] mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Boxes className="h-6 w-6 text-primary" /> Inventory
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            data-file-action
            onClick={handleExport}
            disabled={exporting}
            className="items-center justify-center gap-2"
          >
            {exporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}{' '}
            {exporting ? 'Mengekspor...' : 'Export Excel'}
          </Button>
          {isSuperAdmin && (
          <Button
            variant="outline"
            data-file-action
            onClick={() => {
              setImportDialogOpen(true);
              setImportFile(null);
              setImportResult(null);
              setImportError(null);
            }}
            className="items-center justify-center gap-2"
          >
            <Upload className="h-4 w-4" /> Import Excel
          </Button>
          )}
          <Button onClick={() => fetchData()} className="items-center justify-center gap-2">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Segarkan
          </Button>
        </div>
      </div>

      {qtySuccess && (
        <div className="flex items-center gap-2 p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 text-sm">
          <Check className="h-4 w-4 flex-shrink-0" /> {qtySuccess}
        </div>
      )}
      {exportError && (
        <div className="flex items-center gap-2 p-3 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-sm">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" /> {exportError}
        </div>
      )}

      {/* Filters */}
      <Card>
        <CardContent className="pt-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            <div className="space-y-2">
              <Label>Entitas Aktif</Label>
              <div className="flex h-9 items-center gap-2 rounded-md border border-input bg-muted/40 px-3 text-sm">
                <Globe className="h-4 w-4 text-muted-foreground" />
                <span className="font-medium">
                  {entityFilter === 'ALL' ? 'Semua Entitas' : entityFilter}
                </span>
                <span className="text-xs text-muted-foreground">(dari sidebar)</span>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="inv-date" className="flex items-center gap-1">
                <CalendarDays className="h-3.5 w-3.5" /> Stok per Tanggal
              </Label>
              <Input
                id="inv-date"
                type="date"
                value={asOfDate}
                onChange={(e) => setAsOfDate(e.target.value)}
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="inv-search">Cari Barang / Rak</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  id="inv-search"
                  placeholder="Ketik nama barang atau nomor rak..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9"
                />
              </div>
            </div>
          </div>
          <p className="text-xs text-muted-foreground mt-3">
            Menampilkan stok gudang per tanggal{' '}
            <span className="font-semibold text-foreground">
              {formatDateLong(asOfDate)}
            </span>
            {data && (
              <>
                {' '}— {data.totals.lotCount} lot, {data.totals.skuCount} SKU,{' '}
                {data.totals.totalQty.toLocaleString('id-ID')} unit
              </>
            )}
          </p>
        </CardContent>
      </Card>

      {/* Stock Table */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Package className="h-5 w-5 text-primary" /> Daftar Stok per Lot
          </CardTitle>
        </CardHeader>
        <CardContent>
          {selectedLots.length > 0 && (
            <div className="mb-3 flex items-center gap-2 flex-wrap rounded-lg border border-primary/30 bg-primary/5 px-3 py-2">
              <span className="text-sm font-medium">
                {selectedLots.length} lot dipilih
              </span>
              <span className="flex-1" />
              {isSuperAdmin && (
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={openBulkDelete}
                  className="gap-1.5"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Hapus Terpilih
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() => setSelectedKeys(new Set())}
              >
                Batal Pilih
              </Button>
            </div>
          )}
          {error ? (
            <div className="flex items-center gap-2 p-4 rounded-lg border border-destructive/20 bg-destructive/10 text-destructive text-sm">
              <AlertTriangle className="h-4 w-4" /> {error}
            </div>
          ) : loading ? (
            <div className="flex justify-center py-14">
              <RefreshCw className="h-7 w-7 animate-spin text-primary" />
            </div>
          ) : lots.length === 0 ? (
            <div className="text-center py-14 text-muted-foreground">
              <Info className="h-10 w-10 mx-auto mb-3 opacity-50" />
              <p>Tidak ada stok pada tanggal ini.</p>
              <p className="text-sm mt-1">
                Coba pilih tanggal lain, atau pastikan terdapat transaksi
                inbound sebelum tanggal tersebut.
              </p>
            </div>
          ) : isNativeApp ? (
            <div className="space-y-2.5">
              {lots.map((lot, idx) => (
                <div
                  key={`${lot.skuName}-${lot.rackId}-${lot.expiredDate}-${idx}`}
                  className="rounded-xl border border-border bg-card/70 p-3 cursor-pointer active:bg-accent/50 transition-colors"
                  onClick={() => openDetail(lot)}
                >
                  <div className="flex items-start gap-2.5">
                    <div className="pt-1" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-primary cursor-pointer"
                        checked={selectedKeys.has(lotKey(lot))}
                        onChange={() => toggleSelectLot(lot)}
                        aria-label={`Pilih ${lot.skuName} di rak ${lot.rackId}`}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        {isSuperAdmin ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setItemMenuLot(lot);
                            }}
                            className="text-left text-[15px] font-semibold leading-snug break-words hover:text-primary hover:underline"
                            title="Klik untuk membuka menu edit kuantitas"
                          >
                            {lot.skuName}
                          </button>
                        ) : (
                          <p className="text-[15px] font-semibold leading-snug break-words">
                            {lot.skuName}
                          </p>
                        )}
                        <span className="shrink-0 rounded-lg border border-primary/30 bg-primary/15 px-2 py-0.5 text-sm font-bold text-primary">
                          {lot.qty.toLocaleString('id-ID')}
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span className="font-mono">#{idx + 1}</span>
                        <span className="font-mono">SKU: {lot.skuId || '-'}</span>
                        <span className="font-mono">
                          Rak: <span className="font-semibold text-foreground">{lot.rackId}</span>
                        </span>
                        <span>Entitas: {lot.entitas}</span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <span className={`text-xs ${expClass(lot)}`}>
                          Exp: {formatDateLong(lot.expiredDate)}
                        </span>
                        {lot.expiredDate !== '-' && (
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {lot.daysToExpiry < 0
                              ? `Lewat ${Math.abs(lot.daysToExpiry)} hari`
                              : `${lot.daysToExpiry} hari lagi`}
                          </span>
                        )}
                      </div>
                      {isSuperAdmin && (
                        <div className="mt-2.5 flex gap-2" onClick={(e) => e.stopPropagation()}>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openTransfer(lot)}
                            className="flex-1 gap-1.5"
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" /> Transfer
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => {
                              setDeleteLot(lot);
                              setDeleteError(null);
                            }}
                            className="flex-1 gap-1.5"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Hapus
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[560px] overflow-y-auto rounded-lg border border-border">
              <Table>
                <TableHeader className="sticky top-0 bg-popover/95 backdrop-blur-md z-10">
                  <TableRow>
                    <TableHead className="w-10 text-center">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-primary cursor-pointer"
                        checked={allVisibleSelected}
                        ref={(el) => {
                          if (el) el.indeterminate = someVisibleSelected;
                        }}
                        onChange={toggleSelectAll}
                        aria-label="Pilih semua lot yang tampil"
                        title="Pilih Semua"
                      />
                    </TableHead>
                    <TableHead className="w-12 text-center">No</TableHead>
                    <TableHead className="w-28">Nomor SKU</TableHead>
                    <TableHead>Nama Barang</TableHead>
                    <TableHead className="w-36">Nomor Rak</TableHead>
                    <TableHead className="w-28 text-right">Qty</TableHead>
                    <TableHead className="w-52 text-center">Tanggal Kadaluwarsa</TableHead>
                    <TableHead className="w-52 text-center">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lots.map((lot, idx) => (
                    <TableRow
                      key={`${lot.skuName}-${lot.rackId}-${lot.expiredDate}-${idx}`}
                      className="odd:bg-muted/30 hover:bg-accent/60 transition-colors cursor-pointer"
                      onClick={() => openDetail(lot)}
                      title="Klik untuk melihat detail & mengubah tanggal kedaluwarsa"
                    >
                      <TableCell
                        className="text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-primary cursor-pointer"
                          checked={selectedKeys.has(lotKey(lot))}
                          onChange={() => toggleSelectLot(lot)}
                          aria-label={`Pilih ${lot.skuName} di rak ${lot.rackId}`}
                        />
                      </TableCell>
                      <TableCell className="text-center text-sm text-muted-foreground">
                        {idx + 1}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{lot.skuId || '-'}</TableCell>
                      <TableCell className="text-sm font-medium">
                        {isSuperAdmin ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setItemMenuLot(lot);
                            }}
                            className="text-left font-medium hover:text-primary hover:underline"
                            title="Klik untuk membuka menu edit kuantitas"
                          >
                            {lot.skuName}
                          </button>
                        ) : (
                          lot.skuName
                        )}
                      </TableCell>
                      <TableCell className="font-mono text-sm">{lot.rackId}</TableCell>
                      <TableCell className="text-right text-sm font-semibold">
                        {lot.qty.toLocaleString('id-ID')}
                      </TableCell>
                      <TableCell className={`text-center text-sm ${expClass(lot)}`}>
                        {formatDateLong(lot.expiredDate)}
                      </TableCell>
                      <TableCell
                        className="text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {isSuperAdmin ? (
                        <div className="flex items-center justify-center gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openTransfer(lot)}
                            className="gap-1.5"
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" /> Transfer
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => {
                              setDeleteLot(lot);
                              setDeleteError(null);
                            }}
                            className="gap-1.5"
                            title={`Hapus lot ${lot.skuName} di rak ${lot.rackId}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Hapus
                          </Button>
                        </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Menu aksi saat nama barang diklik (Super Admin) */}
      <Dialog
        open={itemMenuLot !== null}
        onOpenChange={(open) => {
          if (!open) setItemMenuLot(null);
        }}
      >
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>{itemMenuLot?.skuName}</DialogTitle>
            <DialogDescription>
              {itemMenuLot && (
                <>
                  SKU {itemMenuLot.skuId || '-'} · Rak {itemMenuLot.rackId} · Qty{' '}
                  {itemMenuLot.qty.toLocaleString('id-ID')} · Exp{' '}
                  {formatDateLong(itemMenuLot.expiredDate)}
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Button
              type="button"
              variant="outline"
              className="justify-start gap-2"
              onClick={() => {
                if (itemMenuLot) openEditQty(itemMenuLot);
              }}
            >
              <Pencil className="h-4 w-4" /> Edit Kuantitas
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="justify-start gap-2"
              onClick={() => {
                const lot = itemMenuLot;
                setItemMenuLot(null);
                if (lot) openDetail(lot);
              }}
            >
              <Info className="h-4 w-4" /> Lihat Detail Lot
            </Button>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setItemMenuLot(null)}>
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Kuantitas Dialog */}
      <Dialog
        open={editQtyLot !== null}
        onOpenChange={(open) => {
          if (!open && !editQtyLoading) {
            setEditQtyLot(null);
            setEditQtyError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pencil className="h-5 w-5 text-primary" /> Edit Kuantitas
            </DialogTitle>
            <DialogDescription>
              Ubah kuantitas lot stok. Selisih perubahan otomatis dicatat sebagai
              penyesuaian ledger (EDIT_QTY).
            </DialogDescription>
          </DialogHeader>
          {editQtyLot && (
            <div className="space-y-4">
              <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm space-y-1">
                <p>
                  <span className="text-muted-foreground">Nama Barang:</span>{' '}
                  <span className="font-semibold">{editQtyLot.skuName}</span>
                </p>
                <p>
                  <span className="text-muted-foreground">Rak:</span>{' '}
                  <span className="font-mono font-semibold">{editQtyLot.rackId}</span>{' '}
                  <span className="text-muted-foreground"> · Exp:</span>{' '}
                  {formatDateLong(editQtyLot.expiredDate)}
                </p>
                <p>
                  <span className="text-muted-foreground">Kuantitas saat ini:</span>{' '}
                  <span className="font-semibold">
                    {editQtyLot.qty.toLocaleString('id-ID')}
                  </span>
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="inventory-edit-qty">Kuantitas Baru</Label>
                <Input
                  id="inventory-edit-qty"
                  type="number"
                  min={0}
                  step="any"
                  value={editQtyValue}
                  onChange={(e) => setEditQtyValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !editQtyLoading) handleUpdateQty();
                  }}
                  disabled={editQtyLoading}
                  autoFocus
                />
                <p className="text-xs text-muted-foreground">
                  Isi 0 untuk mengosongkan lot ini, atau angka positif untuk menyesuaikan.
                </p>
              </div>
              {editQtyError && (
                <div className="flex items-center gap-2 p-3 rounded-lg border border-destructive/20 bg-destructive/10 text-destructive text-sm">
                  <AlertTriangle className="h-4 w-4 flex-shrink-0" /> {editQtyError}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditQtyLot(null)}
              disabled={editQtyLoading}
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={handleUpdateQty}
              disabled={editQtyLoading || editQtyValue.trim() === ''}
              className="gap-1.5"
            >
              {editQtyLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              {editQtyLoading ? 'Menyimpan...' : 'Simpan Kuantitas'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Import Excel Dialog */}
      <Dialog open={importDialogOpen} onOpenChange={setImportDialogOpen}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Upload className="h-5 w-5" /> Import Excel Inventory
            </DialogTitle>
            <DialogDescription>
              Unggah Excel stok fisik untuk rekonsiliasi. Format kolom:{' '}
              <span className="font-mono">
                Nama Barang | Rak | Tanggal Kadaluwarsa | Qty Fisik
              </span>
              . Sistem membuat penyesuaian ledger agar stok sistem sama
              dengan qty fisik per lot.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="import-file">File Excel (.xlsx)</Label>
              <Input
                id="import-file"
                type="file"
                accept=".xlsx,.xls"
                onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
                disabled={importLoading}
              />
              <p className="text-xs text-muted-foreground">
                Baris pertama harus header persis:{' '}
                <span className="font-mono">
                  Nama Barang, Rak, Tanggal Kadaluwarsa, Qty Fisik
                </span>
              </p>
            </div>

            {importError && (
              <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">
                {importError}
              </div>
            )}

            {importResult && (
              <div className="space-y-2">
                <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm rounded-lg">
                  Import selesai: {importResult.imported} baris diproses,{' '}
                  {importResult.adjusted} penyesuaian dibuat.
                  {importResult.racksCreated
                    ? ` ${importResult.racksCreated} rak baru dibuat otomatis.`
                    : ''}
                </div>
                {importResult.errors.length > 0 && (
                  <div className="max-h-40 overflow-y-auto space-y-1 text-sm text-destructive">
                    {importResult.errors.map((err, idx) => (
                      <p key={idx}>
                        Baris {err.row} ({err.sku}): {err.reason}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setImportDialogOpen(false)}
              disabled={importLoading}
            >
              Tutup
            </Button>
            <Button
              type="button"
              onClick={handleImport}
              disabled={!importFile || importLoading}
            >
              {importLoading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Upload className="mr-2 h-4 w-4" />
              )}
              {importLoading ? 'Mengimpor...' : 'Import'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Transfer Stock Dialog */}
      <Dialog
        open={transferLot !== null}
        onOpenChange={(open) => {
          if (!open) setTransferLot(null);
        }}
      >
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ArrowRightLeft className="h-5 w-5" /> Transfer Stok
            </DialogTitle>
            <DialogDescription>
              Pindahkan qty lot ini ke rak tujuan lain dalam entitas yang
              sama. Tanggal kedaluwarsa lot dipertahankan (FEFO aman).
            </DialogDescription>
          </DialogHeader>

          {transferLot && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg border bg-muted/50 p-3">
                  <p className="text-xs text-muted-foreground">Nama Barang</p>
                  <p className="font-semibold">{transferLot.skuName}</p>
                </div>
                <div className="rounded-lg border bg-muted/50 p-3">
                  <p className="text-xs text-muted-foreground">Tanggal Kadaluwarsa</p>
                  <p className="font-semibold">{formatDateLong(transferLot.expiredDate)}</p>
                </div>
                <div className="rounded-lg border bg-muted/50 p-3">
                  <p className="text-xs text-muted-foreground">Rak Asal</p>
                  <p className="font-mono font-semibold">{transferLot.rackId}</p>
                </div>
                <div className="rounded-lg border bg-muted/50 p-3">
                  <p className="text-xs text-muted-foreground">Stok Tersedia</p>
                  <p className="font-semibold">{transferLot.qty.toLocaleString('id-ID')} unit</p>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="transfer-to-rack">Rak Tujuan <span className="text-destructive">*</span></Label>
                <div className="relative">
                  <Input
                    id="transfer-to-rack"
                    placeholder={
                      transferRacksLoading ? 'Memuat rak...' : 'Ketik untuk mencari rak tujuan'
                    }
                    value={rackSearch}
                    onChange={(e) => {
                      setRackSearch(e.target.value);
                      setToRackId('');
                      setRackListOpen(true);
                    }}
                    onFocus={() => setRackListOpen(true)}
                    onBlur={() => window.setTimeout(() => setRackListOpen(false), 150)}
                    disabled={transferRacksLoading || transferLoading}
                    autoComplete="off"
                  />
                  {rackListOpen && !transferLoading && (
                    <div className="absolute z-50 mt-1 w-full max-h-56 overflow-y-auto rounded-md border border-border bg-popover text-popover-foreground shadow-md">
                      {filteredRacks.length === 0 ? (
                        <p className="px-3 py-2 text-sm text-muted-foreground">
                          Tidak ada rak yang cocok
                        </p>
                      ) : (
                        filteredRacks.slice(0, 200).map((rack) => (
                          <button
                            key={rack}
                            type="button"
                            className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-accent ${
                              rack === toRackId ? 'bg-accent font-semibold' : ''
                            }`}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setToRackId(rack);
                              setRackSearch(rack);
                              setRackListOpen(false);
                            }}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="font-mono">{rack}</span>
                              {destRackZones[rack] && (
                                <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                  {destRackZones[rack]}
                                </span>
                              )}
                            </span>
                            {rack === toRackId && <Check className="h-4 w-4 shrink-0" />}
                          </button>
                        ))
                      )}
                      {filteredRacks.length > 200 && (
                        <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
                          Menampilkan 200 dari {filteredRacks.length} rak — ketik untuk
                          mempersempit
                        </p>
                      )}
                    </div>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {transferRacksLoading
                    ? 'Memuat daftar rak...'
                    : `${destRacks.length} rak tersedia pada entitas ini — ketik untuk mencari, daftar dapat di-scroll.`}
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="transfer-qty">Qty Transfer <span className="text-destructive">*</span></Label>
                <Input
                  id="transfer-qty"
                  type="number"
                  min={1}
                  max={transferLot.qty}
                  placeholder={`Maks ${transferLot.qty}`}
                  value={transferQty}
                  onChange={(e) => setTransferQty(e.target.value)}
                  disabled={transferLoading}
                />
              </div>

              {transferError && (
                <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">
                  {transferError}
                </div>
              )}
              {transferSuccess && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm rounded-lg">
                  {transferSuccess}
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setTransferLot(null)}
              disabled={transferLoading}
            >
              {transferSuccess ? 'Selesai' : 'Batal'}
            </Button>
            {!transferSuccess && (
              <Button
                type="button"
                onClick={handleTransferSubmit}
                disabled={!toRackId || !transferQty || transferLoading}
              >
                {transferLoading ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <ArrowRightLeft className="mr-2 h-4 w-4" />
                )}
                {transferLoading ? 'Memindahkan...' : 'Transfer'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Lot Dialog */}
      <Dialog
        open={deleteLot !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteLot(null);
        }}
      >
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Trash2 className="h-5 w-5" /> Hapus Item Stok?
            </DialogTitle>
            <DialogDescription>
              Lot ini akan dikosongkan dari stok (qty dibuat nol lewat penyesuaian
              Ledger yang teraudit). Tindakan ini tidak dapat dibatalkan dari
              halaman ini.
            </DialogDescription>
          </DialogHeader>
          {deleteLot && (
            <div className="rounded-lg border bg-muted/50 p-3 text-sm space-y-1">
              <p><span className="text-muted-foreground">Nama Barang:</span> <span className="font-semibold">{deleteLot.skuName}</span></p>
              <p><span className="text-muted-foreground">Nomor Rak:</span> <span className="font-mono font-semibold">{deleteLot.rackId}</span></p>
              <p><span className="text-muted-foreground">Qty:</span> <span className="font-semibold">{deleteLot.qty.toLocaleString('id-ID')} unit</span></p>
              <p><span className="text-muted-foreground">Tanggal Kadaluwarsa:</span> <span className="font-semibold">{formatDateLong(deleteLot.expiredDate)}</span></p>
            </div>
          )}
          {deleteError && (
            <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">
              {deleteError}
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteLot(null)} disabled={deleteLoading}>
              Batal
            </Button>
            <Button type="button" variant="destructive" onClick={handleDeleteLot} disabled={deleteLoading}>
              {deleteLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
              {deleteLoading ? 'Menghapus...' : 'Ya, Hapus Item'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Detail Lot + Edit Expired Date Dialog */}
      <Dialog
        open={detailLot !== null}
        onOpenChange={(open) => {
          if (!open) setDetailLot(null);
        }}
      >
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Package className="h-5 w-5" /> Detail Barang
            </DialogTitle>
            <DialogDescription>
              Informasi lot stok. Super Admin dapat mengubah tanggal kedaluwarsa lot ini;
              Super Admin dan Stockkeeper dapat melakukan transfer stok.
            </DialogDescription>
          </DialogHeader>

          {detailLot && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg border bg-muted/50 p-3">
                  <p className="text-xs text-muted-foreground">SKU ID</p>
                  <p className="font-mono font-semibold">{detailLot.skuId || '-'}</p>
                </div>
                <div className="rounded-lg border bg-muted/50 p-3">
                  <p className="text-xs text-muted-foreground">Nama Barang</p>
                  <p className="font-semibold">{detailLot.skuName}</p>
                </div>
                <div className="rounded-lg border bg-muted/50 p-3">
                  <p className="text-xs text-muted-foreground">Nomor Rak</p>
                  <p className="font-mono font-semibold">{detailLot.rackId}</p>
                </div>
                <div className="rounded-lg border bg-muted/50 p-3">
                  <p className="text-xs text-muted-foreground">Entitas</p>
                  <p className="font-semibold">{detailLot.entitas}</p>
                </div>
                <div className="rounded-lg border bg-muted/50 p-3">
                  <p className="text-xs text-muted-foreground">Qty</p>
                  <p className="font-semibold">{detailLot.qty.toLocaleString('id-ID')} unit</p>
                </div>
                <div className="rounded-lg border bg-muted/50 p-3">
                  <p className="text-xs text-muted-foreground">Sisa Masa Berlaku</p>
                  <p className="font-semibold">
                    {detailLot.expiredDate === '-' || !detailLot.expiredDate
                      ? '-'
                      : detailLot.daysToExpiry < 0
                        ? `Lewat ${Math.abs(detailLot.daysToExpiry)} hari`
                        : `${detailLot.daysToExpiry} hari lagi`}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <Label className="flex items-center gap-1.5">
                  <CalendarDays className="h-4 w-4" /> Tanggal Kadaluwarsa Saat Ini
                </Label>
                <p className={`font-semibold ${expClass(detailLot)}`}>
                  {formatDateLong(detailLot.expiredDate)}
                </p>
              </div>

              {isSuperAdmin ? (
                <div className="space-y-2">
                  <Label htmlFor="detail-new-expiry">
                    Ubah Tanggal Kadaluwarsa <span className="text-destructive">*</span>
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      id="detail-new-expiry"
                      type="date"
                      value={newExpiry}
                      onChange={(e) => setNewExpiry(e.target.value)}
                      disabled={expiryLoading}
                    />
                    <Button
                      onClick={handleUpdateExpiry}
                      disabled={expiryLoading || !newExpiry || newExpiry === detailLot.expiredDate}
                      className="gap-1.5 whitespace-nowrap"
                    >
                      {expiryLoading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Check className="h-4 w-4" />
                      )}
                      Simpan
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Menyimpan akan memindahkan seluruh qty lot ({detailLot.qty.toLocaleString('id-ID')} unit) ke tanggal baru melalui penyesuaian Ledger.
                  </p>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <Info className="h-4 w-4" />
                  Hanya Super Admin yang dapat mengubah tanggal kedaluwarsa.
                </p>
              )}

              {expiryError && (
                <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">
                  {expiryError}
                </div>
              )}
              {expirySuccess && (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 text-sm rounded-lg flex items-center gap-2">
                  <Check className="h-4 w-4" /> {expirySuccess}
                </div>
              )}
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-2">
            {detailLot && canTransfer && (
              <Button
                type="button"
                onClick={() => {
                  const lot = detailLot;
                  setDetailLot(null);
                  openTransfer(lot);
                }}
                disabled={expiryLoading}
                className="gap-2 w-full sm:w-auto"
              >
                <ArrowRightLeft className="h-4 w-4" /> Transfer Stok
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => setDetailLot(null)}
              disabled={expiryLoading}
              className="w-full sm:w-auto"
            >
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Delete Dialog */}
      <Dialog
        open={bulkDeleteOpen}
        onOpenChange={(open) => {
          if (!open && !bulkDeleteLoading) setBulkDeleteOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-destructive" /> Hapus Lot Terpilih
            </DialogTitle>
            <DialogDescription>
              {bulkDeleteDone !== null
                ? `Selesai: ${bulkDeleteDone} dari ${bulkTargets.length} lot berhasil dihapus.`
                : `${bulkTargets.length} lot akan dihapus. Qty masing-masing lot dinolkan melalui penyesuaian Ledger (DELETE_STOCK) dan tercatat di audit. Tindakan ini tidak dapat dibatalkan.`}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-56 overflow-y-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nama Barang</TableHead>
                  <TableHead>Rak</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead>Kedaluwarsa</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bulkTargets.map((lot, i) => (
                  <TableRow key={`${lot.skuName}-${lot.rackId}-${lot.expiredDate}-${i}`}>
                    <TableCell className="text-sm font-medium">{lot.skuName}</TableCell>
                    <TableCell className="font-mono text-sm">{lot.rackId}</TableCell>
                    <TableCell className="text-right text-sm">
                      {lot.qty.toLocaleString('id-ID')}
                    </TableCell>
                    <TableCell className="text-sm">{formatDateLong(lot.expiredDate)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {bulkDeleteError && (
            <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">
              {bulkDeleteError}
            </div>
          )}
          {bulkDeleteDone !== null && !bulkDeleteError && (
            <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 text-sm rounded-lg flex items-center gap-2">
              <Check className="h-4 w-4" /> {bulkDeleteDone} lot berhasil dihapus.
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setBulkDeleteOpen(false)}
              disabled={bulkDeleteLoading}
            >
              {bulkDeleteDone !== null ? 'Selesai' : 'Batal'}
            </Button>
            {bulkDeleteDone === null && (
              <Button
                type="button"
                variant="destructive"
                onClick={handleBulkDelete}
                disabled={bulkDeleteLoading || bulkTargets.length === 0}
              >
                {bulkDeleteLoading ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="mr-2 h-4 w-4" />
                )}
                {bulkDeleteLoading
                  ? 'Menghapus...'
                  : `Ya, Hapus ${bulkTargets.length} Lot`}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function InventoryPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 max-w-[1600px] mx-auto">
          <div className="flex justify-center items-center h-64">
            <RefreshCw className="h-8 w-8 animate-spin text-primary" />
          </div>
        </div>
      }
    >
      <InventoryContent />
    </Suspense>
  );
}
