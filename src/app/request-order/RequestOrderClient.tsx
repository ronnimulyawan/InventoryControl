'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ClipboardList, Loader2, Search, AlertTriangle, Zap } from 'lucide-react';
import type { DeliveryOrder } from '@/lib/order-outlet';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';

const DO_PILL: Record<string, string> = {
  MENUNGGU: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  DIPROSES: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  SELESAI: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
};

export default function RequestOrderClient() {
  const router = useRouter();
  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selected, setSelected] = useState<DeliveryOrder | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [checkedDos, setCheckedDos] = useState<Set<string>>(new Set());

  const toggleCheck = (doNumber: string) => {
    setCheckedDos((prev) => {
      const next = new Set(prev);
      if (next.has(doNumber)) next.delete(doNumber);
      else next.add(doNumber);
      return next;
    });
  };

  const toggleCheckAll = () => {
    const eligible = orders.filter((d) => d.status === 'MENUNGGU').map((d) => d.doNumber);
    setCheckedDos((prev) => {
      if (prev.size === eligible.length && eligible.length > 0) return new Set();
      return new Set(eligible);
    });
  };

  const handleBulkGenerate = () => {
    const selectedList = orders.filter((d) => checkedDos.has(d.doNumber));
    if (!selectedList.length) return;
    // Simpan antrian DO yang tersisa (selain yang pertama) ke sessionStorage
    // agar Outbound bisa melanjutkan ke DO berikutnya setelah konfirmasi.
    const queue = selectedList.map((d) => d.doNumber);
    if (queue.length > 1) {
      sessionStorage.setItem('doQueue', JSON.stringify(queue.slice(1)));
    } else {
      sessionStorage.removeItem('doQueue');
    }
    router.push(`/outbound?do=${encodeURIComponent(queue[0])}`);
  };

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('q', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      const res = await fetch(`/api/request-order?${params.toString()}`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        if (!silent) setError(json?.error || 'Gagal memuat Request Order.');
      } else {
        setOrders(Array.isArray(json) ? json : []);
        if (!silent) setCheckedDos(new Set());
      }
    } catch {
      if (!silent) setError('Gagal memuat Request Order.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useRealtimeSync(() => load(true), { intervalMs: 2500 });

  const openDetail = async (doRow: DeliveryOrder) => {
    setSelected(doRow);
    setDetailOpen(true);
    try {
      const res = await fetch(`/api/order-outlet/orders/${encodeURIComponent(doRow.doNumber)}`);
      if (res.ok) setSelected(await res.json());
    } catch {
      // pakai data daftar
    }
  };

  const generatePicking = (doNumber: string) => {
    router.push(`/outbound?do=${encodeURIComponent(doNumber)}`);
  };

  const filters: Array<{ key: string; label: string }> = [
    { key: '', label: 'Semua' },
    { key: 'MENUNGGU', label: 'Menunggu' },
    { key: 'DIPROSES', label: 'Diproses' },
    { key: 'SELESAI', label: 'Selesai' },
  ];

  return (
    <div className="p-6 space-y-6 max-w-[1600px] mx-auto">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <ClipboardList className="h-6 w-6 text-primary" /> Request Order
        </h1>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3 bg-destructive/10 border border-destructive/20 text-destructive rounded-lg text-sm">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" /> {error}
        </div>
      )}

      <div className="flex gap-2 flex-wrap items-center">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Cari nomor DO / outlet..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            className="pl-8"
          />
        </div>
        <div className="flex gap-1 flex-wrap rounded-lg border border-border p-1">
          {filters.map((f) => (
            <button
              key={f.key || 'ALL'}
              onClick={() => setStatusFilter(f.key)}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                statusFilter === f.key
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground hover:bg-accent/60'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <Button onClick={() => load()} disabled={loading} className="gap-1.5">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Cari
        </Button>
        {checkedDos.size > 0 && (
          <Button onClick={handleBulkGenerate} className="gap-1.5 ml-auto">
            <Zap className="h-4 w-4" /> Generate Picking ({checkedDos.size})
          </Button>
        )}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Daftar DO Masuk</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex justify-center py-12"><Loader2 className="h-7 w-7 animate-spin text-primary" /></div>
          ) : orders.length === 0 ? (
            <div className="text-center py-12 text-sm text-muted-foreground">
              Tidak ada DO. Order dari outlet akan muncul di sini.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[640px] overflow-y-auto">
              <Table>
                <TableHeader className="sticky top-0 bg-popover/95 backdrop-blur-md z-10">
                  <TableRow>
                    <TableHead className="w-10 text-center">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-primary cursor-pointer"
                        checked={
                          orders.filter((d) => d.status === 'MENUNGGU').length > 0 &&
                          checkedDos.size === orders.filter((d) => d.status === 'MENUNGGU').length
                        }
                        onChange={toggleCheckAll}
                        aria-label="Pilih semua DO menunggu"
                      />
                    </TableHead>
                    <TableHead>Nomor DO</TableHead>
                    <TableHead>Tanggal</TableHead>
                    <TableHead>Outlet</TableHead>
                    <TableHead>Entitas</TableHead>
                    <TableHead className="text-right">Total Qty</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orders.map((d) => (
                    <TableRow key={d.id} className="hover:bg-accent/50">
                      <TableCell className="text-center">
                        {d.status === 'MENUNGGU' ? (
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-primary cursor-pointer"
                            checked={checkedDos.has(d.doNumber)}
                            onChange={() => toggleCheck(d.doNumber)}
                            aria-label={`Pilih ${d.doNumber}`}
                          />
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <button
                          onClick={() => openDetail(d)}
                          className="font-mono font-semibold text-primary hover:underline"
                        >
                          {d.doNumber}
                        </button>
                      </TableCell>
                      <TableCell>{d.createdAt ? d.createdAt.slice(0, 10) : '-'}</TableCell>
                      <TableCell className="font-medium">{d.outletNama}</TableCell>
                      <TableCell>{d.entitas}</TableCell>
                      <TableCell className="text-right">{d.totalQty.toLocaleString('id-ID')}</TableCell>
                      <TableCell>
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${DO_PILL[d.status] || DO_PILL.MENUNGGU}`}>
                          {d.status}
                        </span>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <Button variant="outline" size="sm" onClick={() => openDetail(d)}>Detail</Button>{' '}
                        {d.status === 'MENUNGGU' ? (
                          <Button size="sm" onClick={() => generatePicking(d.doNumber)} className="gap-1">
                            <Zap className="h-3.5 w-3.5" /> Generate Picking
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">{d.status === 'SELESAI' ? 'Selesai (packing terbit)' : 'Picking dibuat'}</span>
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

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="sm:max-w-[680px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-mono">{selected?.doNumber}</DialogTitle>
            <DialogDescription>
              {selected?.outletNama} ({selected?.entitas}) • {selected?.createdAt?.slice(0, 10)} • Status: {selected?.status}
            </DialogDescription>
          </DialogHeader>
          {selected && (
            <Table>
              <TableHeader><TableRow>
                <TableHead>Nama Barang</TableHead>
                <TableHead className="text-right">Kuantitas Diminta</TableHead>
                <TableHead>Satuan</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {selected.items.map((it) => (
                  <TableRow key={`${it.skuName}-${it.satuan}`}>
                    <TableCell className="font-medium">{it.skuName}</TableCell>
                    <TableCell className="text-right">{it.qtyOrder.toLocaleString('id-ID')}</TableCell>
                    <TableCell>{it.satuan}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {selected?.catatan && <p className="text-sm text-muted-foreground">Catatan: {selected.catatan}</p>}
          <DialogFooter className="gap-2 flex-wrap">
            {selected?.status === 'MENUNGGU' && (
              <Button
                onClick={() => {
                  setDetailOpen(false);
                  generatePicking(selected.doNumber);
                }}
                className="gap-1.5"
              >
                <Zap className="h-4 w-4" /> Generate Picking List
              </Button>
            )}
            <Button variant="outline" onClick={() => setDetailOpen(false)}>Tutup</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
