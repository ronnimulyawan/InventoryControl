'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useEntity } from '@/hooks/useEntity';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertTriangle,
  Check,
  FileSpreadsheet,
  Globe,
  Info,
  Loader2,
  PackageSearch,
  RefreshCw,
  Search,
  Upload,
} from 'lucide-react';
import { format } from 'date-fns';
import { id as localeId } from 'date-fns/locale';
import type { AccurateExportResult } from '@/lib/accurate-export';

interface StockLot {
  skuId: string;
  skuName: string;
  entitas: string;
  rackId: string;
  qty: number;
}

interface AccurateRowLite {
  entity: string;
  skuKey: string;
  skuName: string;
  unit: string;
  qty: number;
}

interface AccurateMeta {
  entity: string;
  asOfDate: string;
  syncedAt: string;
  sourceFile: string;
  count: number;
  totalQty: number;
}

interface SohRowLite {
  entity: string;
  skuKey: string;
  skuName: string;
  soh: number;
}

interface SohMeta {
  entity: string;
  date: string;
  count: number;
  totalSoh: number;
}

interface CatalogSku {
  skuId: string;
  namaBarang: string;
  entitas: string;
}

interface DisplayRow {
  key: string;
  skuId: string;
  skuName: string;
  entitas: string;
  /** Stok sistem AYODONG (Inventory/ledger) per item — total semua rak & lot. */
  qtyAyodong: number;
  qtyAccurate: number | null;
  soh: number | null;
}

type AccurateEntityKey = 'BBB' | 'BBT';

interface LocalAccurateEntity {
  asOfDate: string;
  syncedAt: string;
  sourceFile: string;
  rows: { skuName: string; skuKey: string; unit: string; qty: number }[];
}
type LocalAccurateStore = Partial<Record<AccurateEntityKey, LocalAccurateEntity>>;

const ACC_LOCAL_KEY = 'accurateStock.v1';

function readLocalAccurate(): LocalAccurateStore {
  try {
    const raw = localStorage.getItem(ACC_LOCAL_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalAccurate(store: LocalAccurateStore): void {
  try {
    localStorage.setItem(ACC_LOCAL_KEY, JSON.stringify(store));
  } catch {
    // penyimpanan lokal tidak tersedia (mis. WebView) — abaikan
  }
}

function buildAccurateStateFromLocal(store: LocalAccurateStore): {
  available: boolean;
  local: boolean;
  rows: AccurateRowLite[];
  metaByEntity: Record<string, AccurateMeta>;
} {
  const rows: AccurateRowLite[] = [];
  const metaByEntity: Record<string, AccurateMeta> = {};
  (['BBB', 'BBT'] as AccurateEntityKey[]).forEach((ent) => {
    const e = store[ent];
    if (!e) return;
    let totalQty = 0;
    const list = Array.isArray(e.rows) ? e.rows : [];
    for (const r of list) {
      const qty = Number(r.qty) || 0;
      totalQty += qty;
      rows.push({
        entity: ent,
        skuKey: r.skuKey || String(r.skuName || '').trim().toLowerCase(),
        skuName: r.skuName,
        unit: r.unit || '',
        qty,
      });
    }
    metaByEntity[ent] = {
      entity: ent,
      asOfDate: e.asOfDate || '',
      syncedAt: e.syncedAt || '',
      sourceFile: e.sourceFile || '',
      count: list.length,
      totalQty,
    };
  });
  return { available: false, local: true, rows, metaByEntity };
}

function formatDateLong(isoDate: string): string {
  if (!isoDate || isoDate === '-') return '-';
  const d = new Date(isoDate + 'T00:00:00');
  if (isNaN(d.getTime())) return isoDate;
  return format(d, 'dd MMM yyyy', { locale: localeId });
}

export default function QtyStockActualClient() {
  const { data: session } = useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;
  const canSyncAccurate =
    role === 'super-admin' || role === 'manager' || role === 'admin-warehouse';

  const { entity: entityFilter, badge } = useEntity();
  const entityLabel = entityFilter === 'ALL' ? 'Semua Entitas' : entityFilter;

  const [stockLots, setStockLots] = useState<StockLot[]>([]);
  const [catalog, setCatalog] = useState<CatalogSku[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [accurateStock, setAccurateStock] = useState<{
    available: boolean;
    local: boolean;
    rows: AccurateRowLite[];
    metaByEntity: Record<string, AccurateMeta>;
  }>({ available: false, local: false, rows: [], metaByEntity: {} });

  const [sohData, setSohData] = useState<{
    date: string;
    rows: SohRowLite[];
    metaByEntity: Record<string, SohMeta>;
  }>({ date: '', rows: [], metaByEntity: {} });

  // Dialog upload Qty Accurate
  const [accDialogOpen, setAccDialogOpen] = useState(false);
  const [accFile, setAccFile] = useState<File | null>(null);
  const [accParsed, setAccParsed] = useState<AccurateExportResult | null>(null);
  const [accParsing, setAccParsing] = useState(false);
  const [accSaving, setAccSaving] = useState(false);
  const [accError, setAccError] = useState<string | null>(null);
  const [accSuccess, setAccSuccess] = useState<string | null>(null);

  const loadStock = useCallback(async () => {
    try {
      const params = new URLSearchParams({ ent: entityFilter, asOf: jakartaDateKey() });
      const res = await fetch(`/api/inventory/stock?${params.toString()}`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('Gagal memuat stok gudang');
      const json = await res.json();
      setStockLots(Array.isArray(json?.lots) ? json.lots : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat stok gudang');
    } finally {
      setLoading(false);
    }
  }, [entityFilter]);

  const loadAccurateStock = useCallback(async () => {
    try {
      const res = await fetch('/api/inventory/accurate-stock?ent=ALL', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json().catch(() => null);
        if (json?.available) {
          setAccurateStock({
            available: true,
            local: false,
            rows: Array.isArray(json.rows) ? json.rows : [],
            metaByEntity: json.metaByEntity || {},
          });
          return;
        }
      }
    } catch {
      // abaikan — pakai penyimpanan lokal perangkat
    }
    setAccurateStock(buildAccurateStateFromLocal(readLocalAccurate()));
  }, []);

  const loadSoh = useCallback(async () => {
    try {
      const res = await fetch('/api/inventory/opname-soh?ent=ALL', { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json().catch(() => null);
      if (json) {
        setSohData({
          date: String(json.date || ''),
          rows: Array.isArray(json.rows) ? json.rows : [],
          metaByEntity: json.metaByEntity || {},
        });
      }
    } catch {
      // abaikan — SOH kosong
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/sku?action=names', { cache: 'no-store' });
        const data = res.ok ? await res.json() : [];
        if (!cancelled) setCatalog(Array.isArray(data) ? data : []);
      } catch {
        if (!cancelled) setCatalog([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    // Muat setelah render pertama (menghindari setState sinkron di body effect).
    const timer = setTimeout(() => {
      loadStock();
      loadAccurateStock();
      loadSoh();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadStock, loadAccurateStock, loadSoh]);

  useRealtimeSync(() => {
    loadStock();
    loadAccurateStock();
    loadSoh();
  }, { intervalMs: 2500 });

  // Gabungkan daftar item dari stok Inventory, Qty Accurate, dan SOH Opname.
  const displayRows = useMemo<DisplayRow[]>(() => {
    const map = new Map<string, DisplayRow>();

    const catalogByKey = new Map<string, string>();
    for (const c of catalog) {
      catalogByKey.set(
        `${String(c.namaBarang || '').trim().toLowerCase()}|${String(c.entitas || '').toUpperCase()}`,
        c.skuId || ''
      );
    }

    const upsert = (entityRaw: string, nameRaw: string, skuIdHint?: string): DisplayRow | null => {
      const ent = String(entityRaw || '').toUpperCase();
      if (ent !== 'BBB' && ent !== 'BBT') return null;
      if (entityFilter !== 'ALL' && ent !== entityFilter) return null;
      const skuName = String(nameRaw || '').trim();
      if (!skuName) return null;
      const nameKey = skuName.toLowerCase();
      const key = `${nameKey}|${ent}`;
      let row = map.get(key);
      if (!row) {
        row = {
          key,
          skuId: skuIdHint || catalogByKey.get(`${nameKey}|${ent}`) || '',
          skuName,
          entitas: ent,
          qtyAyodong: 0,
          qtyAccurate: null,
          soh: null,
        };
        map.set(key, row);
      } else if (!row.skuId) {
        row.skuId = skuIdHint || catalogByKey.get(`${nameKey}|${ent}`) || '';
      }
      return row;
    };

    // 1) Item dari stok Inventory (level item, abaikan rak) → Qty Ayodong.
    for (const lot of stockLots) {
      const row = upsert(lot.entitas, lot.skuName, lot.skuId);
      if (row) row.qtyAyodong += Number(lot.qty) || 0;
    }
    // 2) Qty Accurate (file export Excel Accurate).
    for (const r of accurateStock.rows) {
      const row = upsert(r.entity, r.skuName);
      if (row) row.qtyAccurate = (row.qtyAccurate ?? 0) + (Number(r.qty) || 0);
    }
    // 3) SOH hasil Stock Opname hari ini.
    for (const r of sohData.rows) {
      const row = upsert(r.entity, r.skuName);
      if (row) row.soh = (row.soh ?? 0) + (Number(r.soh) || 0);
    }

    return [...map.values()].sort((a, b) =>
      a.skuName.localeCompare(b.skuName, 'id', { numeric: true, sensitivity: 'base' })
    );
  }, [stockLots, accurateStock.rows, sohData.rows, catalog, entityFilter]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return displayRows;
    return displayRows.filter(
      (r) => r.skuName.toLowerCase().includes(q) || r.skuId.toLowerCase().includes(q)
    );
  }, [displayRows, search]);

  const metaSummary = useMemo(() => {
    const ents = entityFilter === 'ALL' ? ['BBB', 'BBT'] : [entityFilter];
    const accMetas = ents
      .map((e) => accurateStock.metaByEntity[e])
      .filter(Boolean) as AccurateMeta[];
    const sohMetas = ents.map((e) => sohData.metaByEntity[e]).filter(Boolean) as SohMeta[];
    return { accMetas, sohMetas };
  }, [entityFilter, accurateStock.metaByEntity, sohData.metaByEntity]);

  async function handleAccurateFile(file: File | null) {
    setAccFile(file);
    setAccParsed(null);
    setAccError(null);
    setAccSuccess(null);
    if (!file) return;
    setAccParsing(true);
    try {
      const buffer = await file.arrayBuffer();
      const { parseAccurateExport } = await import('@/lib/accurate-export');
      const parsed = parseAccurateExport(buffer, file.name);
      setAccParsed(parsed);
    } catch (e) {
      setAccError(e instanceof Error ? e.message : 'Gagal membaca file export Accurate');
    } finally {
      setAccParsing(false);
    }
  }

  async function handleSaveAccurate(force = false) {
    if (!accParsed || !accFile) return;
    setAccSaving(true);
    setAccError(null);
    setAccSuccess(null);
    try {
      const res = await fetch('/api/inventory/accurate-stock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity: accParsed.entity,
          asOfDate: accParsed.asOfDate || null,
          sourceFile: accFile.name,
          force,
          rows: accParsed.rows.map((r) => ({
            skuName: r.skuName,
            skuKey: r.skuKey,
            unit: r.unit,
            qty: r.qty,
          })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 409 && !force) {
        const ok = window.confirm(
          `${json.error || 'Tanggal file lebih lama dari data tersimpan.'} Tetap simpan?`
        );
        if (ok) {
          await handleSaveAccurate(true);
          return;
        }
        setAccSaving(false);
        return;
      }
      if (!res.ok) throw new Error(json.error || 'Gagal menyimpan Qty Accurate');

      if (json.available === false) {
        // Tabel server belum tersedia → simpan di perangkat ini.
        const store = readLocalAccurate();
        store[accParsed.entity] = {
          asOfDate: accParsed.asOfDate || '',
          syncedAt: new Date().toISOString(),
          sourceFile: accFile.name,
          rows: accParsed.rows.map((r) => ({
            skuName: r.skuName,
            skuKey: r.skuKey,
            unit: r.unit,
            qty: r.qty,
          })),
        };
        writeLocalAccurate(store);
        setAccurateStock(buildAccurateStateFromLocal(store));
        setAccSuccess(
          `Qty Accurate ${accParsed.entity} disimpan di perangkat ini (${accParsed.rows.length} SKU). ${json.message || 'Penyimpanan server belum tersedia.'}`
        );
      } else {
        setAccSuccess(
          `Qty Accurate ${accParsed.entity} tersimpan (${accParsed.rows.length} SKU, total ${accParsed.totalQty.toLocaleString('id-ID')} unit).`
        );
        await loadAccurateStock();
      }
    } catch (e) {
      setAccError(e instanceof Error ? e.message : 'Gagal menyimpan Qty Accurate');
    } finally {
      setAccSaving(false);
    }
  }

  return (
    <div className="p-6 space-y-5 max-w-[1400px] mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <PackageSearch className="h-6 w-6 text-primary" /> Qty Stock Actual
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Perbandingan Qty Ayodong (stok sistem), Qty Accurate, dan SOH hasil Stock Opname
            per item (tanpa rak).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${badge.badge}`}
          >
            <Globe className="h-3 w-3" /> {entityLabel}
          </span>
          {canSyncAccurate && (
            <Button
              type="button"
              variant="outline"
              data-file-action
              onClick={() => {
                setAccDialogOpen(true);
                setAccFile(null);
                setAccParsed(null);
                setAccError(null);
                setAccSuccess(null);
              }}
              className="items-center justify-center gap-2"
            >
              <FileSpreadsheet className="h-4 w-4" /> Upload Qty Accurate
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              loadStock();
              loadAccurateStock();
              loadSoh();
            }}
            disabled={loading}
            className="items-center justify-center gap-2"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Segarkan
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3 rounded-lg border border-destructive/20 bg-destructive/10 text-destructive text-sm">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" /> {error}
        </div>
      )}

      {/* Info sync */}
      <Card>
        <CardContent className="pt-5 space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-muted-foreground">
            <p>
              <span className="font-semibold text-foreground">Qty Accurate:</span>{' '}
              {metaSummary.accMetas.length === 0 ? (
                canSyncAccurate ? (
                  'belum ada — klik "Upload Qty Accurate" untuk mengunggah file export Excel dari Accurate.'
                ) : (
                  'belum ada.'
                )
              ) : (
                <>
                  {metaSummary.accMetas
                    .map(
                      (m) =>
                        `${m.entity} per ${formatDateLong(m.asOfDate || '')} (${m.count} SKU, ${Number(m.totalQty).toLocaleString('id-ID')} unit)`
                    )
                    .join(' · ')}
                  {accurateStock.local ? ' · tersimpan di perangkat ini' : ''}
                </>
              )}
            </p>
            <p>
              <span className="font-semibold text-foreground">SOH Stock Opname:</span>{' '}
              {metaSummary.sohMetas.length === 0
                ? 'belum ada hitungan hari ini.'
                : metaSummary.sohMetas
                    .map(
                      (m) =>
                        `${m.entity} per ${formatDateLong(m.date || '')} (${m.count} SKU, ${Number(m.totalSoh).toLocaleString('id-ID')} unit)`
                    )
                    .join(' · ')}
            </p>
          </div>
          <div className="max-w-sm">
            <Label htmlFor="qsa-search" className="text-xs text-muted-foreground">
              Cari Nomor SKU / Nama Barang
            </Label>
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                id="qsa-search"
                placeholder="Cari SKU atau nama barang…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Tabel */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <PackageSearch className="h-5 w-5 text-primary" /> Qty Stock Actual{' '}
            <span className="text-xs font-normal text-muted-foreground">
              ({filteredRows.length} item)
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex justify-center py-14">
              <RefreshCw className="h-7 w-7 animate-spin text-primary" />
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="text-center py-14 text-muted-foreground">
              <Info className="h-10 w-10 mx-auto mb-3 opacity-50" />
              <p>Belum ada data item.</p>
              <p className="text-sm mt-1">
                Unggah file Qty Accurate atau input Stock Opname terlebih dahulu.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <Table>
                <TableHeader className="bg-popover/95">
                  <TableRow>
                    <TableHead className="w-36">Nomor SKU</TableHead>
                    <TableHead>Nama Barang</TableHead>
                    <TableHead className="w-36 text-right">Qty Ayodong</TableHead>
                    <TableHead className="w-36 text-right">Qty Accurate</TableHead>
                    <TableHead className="w-32 text-right">SOH</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredRows.map((row) => (
                    <TableRow
                      key={row.key}
                      className="odd:bg-muted/30 hover:bg-accent/60 transition-colors"
                    >
                      <TableCell className="font-mono text-xs">{row.skuId || '-'}</TableCell>
                      <TableCell className="text-sm font-medium">{row.skuName}</TableCell>
                      <TableCell className="text-right text-sm">
                        <span className="font-semibold text-sky-400">
                          {row.qtyAyodong.toLocaleString('id-ID')}
                        </span>
                      </TableCell>
                      <TableCell className="text-right text-sm">
                        {row.qtyAccurate === null ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <span className="font-semibold text-primary">
                            {row.qtyAccurate.toLocaleString('id-ID')}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right text-sm">
                        {row.soh === null ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <span className="font-semibold text-emerald-500">
                            {row.soh.toLocaleString('id-ID')}
                          </span>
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

      {/* Dialog Upload Qty Accurate */}
      <Dialog
        open={accDialogOpen}
        onOpenChange={(open) => {
          if (!accSaving) setAccDialogOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5 text-primary" /> Upload Qty Accurate
            </DialogTitle>
            <DialogDescription>
              Unggah file export Excel dari Accurate: <b>Kuantitas Barang per Gudang</b> (BBB)
              atau <b>Item Quantity per Warehouse</b> (BBT). Qty &amp; tanggal as-of dibaca
              otomatis.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs space-y-1">
              {(['BBB', 'BBT'] as const).map((ent) => {
                const m = accurateStock.metaByEntity[ent];
                return (
                  <p key={ent}>
                    <span className="font-semibold">{ent}</span>:{' '}
                    {m ? (
                      <>
                        per {formatDateLong(m.asOfDate || '')} · {m.count} SKU ·{' '}
                        {Number(m.totalQty).toLocaleString('id-ID')} unit
                        {m.sourceFile ? ` · ${m.sourceFile}` : ''}
                      </>
                    ) : (
                      <span className="text-muted-foreground">belum ada data</span>
                    )}
                  </p>
                );
              })}
              {accurateStock.local && (
                <p className="text-muted-foreground">
                  Data tersimpan di perangkat ini (penyimpanan server belum tersedia).
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="accurate-file">File Excel Accurate (.xlsx / .xls)</Label>
              <Input
                id="accurate-file"
                type="file"
                accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                onChange={(e) => handleAccurateFile(e.target.files?.[0] ?? null)}
              />
            </div>

            {accParsing && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Membaca file Excel…
              </div>
            )}

            {accParsed && (
              <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm space-y-1">
                <p>
                  Entitas terdeteksi: <b>{accParsed.entity}</b>
                </p>
                <p>
                  As of Date:{' '}
                  <b>{accParsed.asOfDate ? formatDateLong(accParsed.asOfDate) : '-'}</b>
                </p>
                <p>
                  Jumlah SKU: <b>{accParsed.rows.length}</b> · Total Qty:{' '}
                  <b>{accParsed.totalQty.toLocaleString('id-ID')}</b>
                </p>
                {accParsed.duplicateRows > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {accParsed.duplicateRows} baris duplikat dilewati.
                  </p>
                )}
              </div>
            )}

            {accError && (
              <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                <span>{accError}</span>
              </div>
            )}

            {accSuccess && (
              <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-600">
                <Check className="h-4 w-4 mt-0.5 flex-shrink-0" />
                <span>{accSuccess}</span>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setAccDialogOpen(false)}
              disabled={accSaving}
            >
              Tutup
            </Button>
            <Button
              type="button"
              onClick={() => handleSaveAccurate(false)}
              disabled={!accParsed || accParsing || accSaving}
            >
              {accSaving ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Upload className="mr-1 h-4 w-4" />
              )}
              Simpan Qty Accurate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
