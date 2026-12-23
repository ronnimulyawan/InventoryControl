'use client';

import { useState, useEffect, useCallback } from 'react';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  PackageOpen,
  RefreshCw,
  ArrowRightLeft,
  Loader2,
  AlertTriangle,
  Info,
} from 'lucide-react';
import { format } from 'date-fns';
import { id } from 'date-fns/locale';
import { useNativeApp } from '@/hooks/useNativeApp';
import { useAndroidBack } from '@/hooks/useAndroidBack';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';

interface StagedLot {
  skuName: string;
  entitas: string;
  stageRackId: string;
  qty: number;
  sjNumbers: string[];
  lastInboundAt: string;
}

// Semua varian nama rak Stage (Stage-11, Stage C11, dst.) tidak boleh
// menjadi rak tujuan penempatan.
const STAGE_RACK_RE = /^stage\s*-?\s*c?\s*(11|12)$/i;

export default function StagingPage() {
  const isNativeApp = useNativeApp();
  const [lots, setLots] = useState<StagedLot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionLot, setActionLot] = useState<StagedLot | null>(null);
  useAndroidBack(actionLot !== null, () => setActionLot(null));

  // Placement dialog state
  const [selected, setSelected] = useState<StagedLot | null>(null);
  const [destRacks, setDestRacks] = useState<string[]>([]);
  const [destLoading, setDestLoading] = useState(false);
  const [toRackId, setToRackId] = useState('');
  const [qtyPlace, setQtyPlace] = useState('');
  const [expDate, setExpDate] = useState('');
  const [placing, setPlacing] = useState(false);
  const [placeError, setPlaceError] = useState<string | null>(null);

  const fetchLots = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch('/api/inbound/staging', { cache: 'no-store' });
      if (!res.ok) throw new Error('Gagal memuat antrean staging');
      const json = await res.json();
      setLots(json.lots || []);
      setError(null);
    } catch (e) {
      if (!silent) setError(e instanceof Error ? e.message : 'Gagal memuat antrean staging');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLots();
  }, [fetchLots]);

  // Sinkron realtime: muat ulang antrean saat ada perubahan dari perangkat lain.
  useRealtimeSync(() => fetchLots(true), { intervalMs: 2500 });

  const openPlace = async (lot: StagedLot) => {
    setSelected(lot);
    setToRackId('');
    setQtyPlace('');
    setExpDate('');
    setPlaceError(null);
    setDestRacks([]);
    setDestLoading(true);
    try {
      const res = await fetch(`/api/rack-settings?ent=${encodeURIComponent(lot.entitas)}`);
      if (!res.ok) throw new Error('Gagal memuat daftar rak tujuan');
      const json = await res.json();
      const racks: string[] = (json.racks || [])
        .filter(
          (r: any) =>
            r.status === 'Active' && !STAGE_RACK_RE.test(String(r.rackId).trim())
        )
        .map((r: any) => String(r.rackId))
        .sort();
      setDestRacks(racks);
    } catch (e) {
      setPlaceError(e instanceof Error ? e.message : 'Gagal memuat daftar rak tujuan');
    } finally {
      setDestLoading(false);
    }
  };

  const handlePlace = async () => {
    if (!selected || !toRackId || !expDate) return;
    const qty = Number(qtyPlace);
    if (!Number.isFinite(qty) || qty <= 0) {
      setPlaceError('Qty penempatan harus berupa angka lebih dari 0');
      return;
    }
    if (qty > selected.qty) {
      setPlaceError(`Qty melebihi stok di Stage (${selected.qty})`);
      return;
    }
    setPlacing(true);
    setPlaceError(null);
    try {
      const res = await fetch('/api/inbound/place', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skuName: selected.skuName,
          entitas: selected.entitas,
          fromStageRackId: selected.stageRackId,
          toRackId,
          qty,
          expiredDate: expDate,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menempatkan barang');
      setSelected(null);
      fetchLots();
    } catch (e) {
      setPlaceError(e instanceof Error ? e.message : 'Gagal menempatkan barang');
    } finally {
      setPlacing(false);
    }
  };

  return (
    <div className="p-6 space-y-5 max-w-[1600px] mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <PackageOpen className="h-6 w-6 text-primary" /> Staging Inbound
          </h1>
        </div>
        <Button onClick={() => fetchLots()} className="items-center justify-center gap-2 self-start lg:self-auto">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Segarkan
        </Button>
      </div>

      {/* Queue Table */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <PackageOpen className="h-5 w-5 text-primary" /> Antrean Barang di Stage
          </CardTitle>
        </CardHeader>
        <CardContent>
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
              <p>Tidak ada barang di Stage saat ini.</p>
              <p className="text-sm mt-1">
                Semua barang sudah ditempatkan Stockkeeper ke rak tujuan.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[560px] overflow-y-auto rounded-lg border border-border">
              <Table>
                <TableHeader className="sticky top-0 bg-popover/95 backdrop-blur-md z-10">
                  <TableRow>
                    <TableHead>Nama Barang</TableHead>
                    <TableHead className="w-24 text-center">Entitas</TableHead>
                    <TableHead className="w-32">Stage</TableHead>
                    <TableHead className="w-32 text-right">Qty di Stage</TableHead>
                    <TableHead className="w-56">SJ Terakhir</TableHead>
                    {!isNativeApp && (
                      <TableHead className="w-36 text-center">Aksi</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lots.map((lot, idx) => (
                    <TableRow
                      key={`${lot.skuName}-${lot.stageRackId}-${idx}`}
                      className={`odd:bg-muted/30 hover:bg-accent/60 transition-colors${isNativeApp ? ' cursor-pointer active:bg-accent' : ''}`}
                      onClick={() => {
                        if (isNativeApp) setActionLot(lot);
                      }}
                    >
                      <TableCell className="text-sm font-medium">{lot.skuName}</TableCell>
                      <TableCell className="text-center text-sm">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${lot.entitas === 'BBB' ? 'bg-amber-100 text-amber-800 border-amber-200' : 'bg-sky-100 text-sky-800 border-sky-200'}`}>
                          {lot.entitas}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-sm">{lot.stageRackId}</TableCell>
                      <TableCell className="text-right text-sm font-semibold">
                        {lot.qty.toLocaleString('id-ID')}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {(lot.sjNumbers || []).slice(-3).join(', ') || '-'}
                        {lot.lastInboundAt && (
                          <span className="block text-xs">
                            {format(new Date(lot.lastInboundAt), 'dd MMM yyyy HH:mm', { locale: id })}
                          </span>
                        )}
                      </TableCell>
                      {!isNativeApp && (
                        <TableCell className="text-center">
                          <Button size="sm" variant="outline" onClick={() => openPlace(lot)} className="gap-1.5">
                            <ArrowRightLeft className="h-3.5 w-3.5" /> Tempatkan
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Bottom-sheet Menu Aksi (khusus aplikasi Android): muncul saat baris list diklik */}
      {isNativeApp && actionLot && (
        <div className="fixed inset-0 z-50">
          <div
            className="absolute inset-0 bg-background/70 backdrop-blur-sm"
            onClick={() => setActionLot(null)}
          />
          <div
            className="absolute inset-x-0 bottom-0 rounded-t-2xl bg-popover text-popover-foreground border-t border-border p-4 shadow-2xl"
            style={{ paddingBottom: 'calc(var(--safe-bottom) + 1rem)' }}
          >
            <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-muted-foreground/30" />
            <div className="mb-3">
              <p className="text-sm font-bold truncate">{actionLot.skuName}</p>
              <p className="text-xs text-muted-foreground">
                Stage {actionLot.stageRackId} · {actionLot.entitas} · Qty {actionLot.qty.toLocaleString('id-ID')}
              </p>
            </div>
            <div className="space-y-2">
              <Button
                className="w-full justify-center gap-2"
                onClick={() => {
                  const lot = actionLot;
                  setActionLot(null);
                  openPlace(lot);
                }}
              >
                <ArrowRightLeft className="h-4 w-4" /> Tempatkan ke Rak
              </Button>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => setActionLot(null)}
              >
                Batal
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Placement Dialog */}
      <Dialog open={selected !== null} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ArrowRightLeft className="h-5 w-5" /> Tempatkan Barang ke Rak
            </DialogTitle>
            <DialogDescription>
              Pindahkan barang dari Stage ke rak tujuan dan isi tanggal kedaluwarsanya.
            </DialogDescription>
          </DialogHeader>

          {selected && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg border bg-muted/50 p-3">
                  <p className="text-xs text-muted-foreground">Nama Barang</p>
                  <p className="font-semibold">{selected.skuName}</p>
                </div>
                <div className="rounded-lg border bg-muted/50 p-3">
                  <p className="text-xs text-muted-foreground">Dari Stage</p>
                  <p className="font-mono font-semibold">{selected.stageRackId} ({selected.entitas})</p>
                </div>
                <div className="rounded-lg border bg-muted/50 p-3 col-span-2">
                  <p className="text-xs text-muted-foreground">Stok di Stage</p>
                  <p className="font-semibold">{selected.qty.toLocaleString('id-ID')} unit</p>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="place-to-rack">Rak Tujuan <span className="text-destructive">*</span></Label>
                <Select value={toRackId} onValueChange={setToRackId} disabled={destLoading || placing}>
                  <SelectTrigger id="place-to-rack">
                    <SelectValue placeholder={destLoading ? 'Memuat rak...' : 'Pilih rak tujuan'} />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    {destRacks.map((rack) => (
                      <SelectItem key={rack} value={rack}>{rack}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {destRacks.length === 0 && !destLoading && (
                  <p className="text-xs text-muted-foreground">Tidak ada rak aktif pada entitas ini.</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="place-qty">Qty Dipindahkan <span className="text-destructive">*</span></Label>
                  <Input
                    id="place-qty"
                    type="number"
                    min={0}
                    step="any"
                    placeholder={`Maks ${selected.qty}`}
                    value={qtyPlace}
                    onChange={(e) => setQtyPlace(e.target.value)}
                    disabled={placing}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="place-exp">Tanggal Kadaluwarsa <span className="text-destructive">*</span></Label>
                  <Input
                    id="place-exp"
                    type="date"
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    disabled={placing}
                  />
                </div>
              </div>

              {placeError && (
                <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">
                  {placeError}
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSelected(null)} disabled={placing}>
              Batal
            </Button>
            <Button
              type="button"
              onClick={handlePlace}
              disabled={!toRackId || !expDate || !qtyPlace || placing}
            >
              {placing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ArrowRightLeft className="mr-2 h-4 w-4" />}
              {placing ? 'Menempatkan...' : 'Tempatkan ke Rak'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
