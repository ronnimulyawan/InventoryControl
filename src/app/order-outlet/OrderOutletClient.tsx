'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useSession } from 'next-auth/react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  PackagePlus,
  Plus,
  Trash2,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Search,
} from 'lucide-react';
import type { Outlet, DeliveryOrder } from '@/lib/order-outlet';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';

interface SkuOption {
  skuId: string;
  namaBarang: string;
  entitas: string;
  satuan: string;
}

interface DraftItem {
  key: string;
  skuKey: string;
  skuId: string;
  skuName: string;
  satuan: string;
  qty: string;
}

const DO_PILL: Record<string, string> = {
  MENUNGGU: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  DIPROSES: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  SELESAI: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
};

function newDraftItem(): DraftItem {
  return {
    key: Math.random().toString(36).slice(2, 10),
    skuKey: '',
    skuId: '',
    skuName: '',
    satuan: 'Pcs',
    qty: '',
  };
}

export default function OrderOutletClient() {
  const { data: session } = useSession();
  const role = (session?.user as any)?.role as string | undefined;
  const isOutletRole = role === 'outlet';

  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [outletId, setOutletId] = useState('');
  const [skuOptions, setSkuOptions] = useState<SkuOption[]>([]);
  const [draftItems, setDraftItems] = useState<DraftItem[]>([newDraftItem()]);
  const [catatan, setCatatan] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [createdDo, setCreatedDo] = useState<DeliveryOrder | null>(null);

  const [myDos, setMyDos] = useState<DeliveryOrder[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [selectedDo, setSelectedDo] = useState<DeliveryOrder | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [search, setSearch] = useState('');

  const selectedOutlet = outlets.find((o) => o.id === outletId);
  const visibleSkus = useMemo(() => {
    if (!selectedOutlet) return skuOptions;
    return skuOptions.filter((s) => !s.entitas || s.entitas === selectedOutlet.entitas);
  }, [skuOptions, selectedOutlet]);

  // Pilihan satuan dari katalog (unik, kapitalisasi dari kemunculan pertama).
  const unitOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const s of skuOptions) {
      const u = (s.satuan || '').trim();
      if (u && !seen.has(u.toLowerCase())) seen.set(u.toLowerCase(), u);
    }
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  }, [skuOptions]);

  const loadDos = useCallback(async (silent = false) => {
    if (!silent) setListLoading(true);
    try {
      const res = await fetch('/api/order-outlet/orders?limit=100', { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (res.ok && Array.isArray(json)) setMyDos(json);
    } catch {
      // abaikan — daftar tetap kosong dengan pesan di bawah
    } finally {
      if (!silent) setListLoading(false);
    }
  }, []);

  useRealtimeSync(() => loadDos(true), { intervalMs: 3000 });

  useEffect(() => {
    (async () => {
      try {
        const [oRes, sRes] = await Promise.all([
          fetch('/api/order-outlet/outlets'),
          fetch('/api/sku?action=names'),
        ]);
        const oJson = await oRes.json().catch(() => []);
        if (Array.isArray(oJson)) {
          setOutlets(oJson);
          // Akun outlet terikat: API hanya mengembalikan outletnya sendiri.
          if (oJson.length === 1) setOutletId(oJson[0].id);
          else if (oJson.length && !isOutletRole) {
            // super-admin: biarkan memilih
          }
        }
        if (sRes.ok) {
          const skus = await sRes.json().catch(() => []);
          if (Array.isArray(skus)) setSkuOptions(skus);
        }
      } catch {
        // pesan tampil lewat daftar kosong
      }
    })();
    loadDos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function updateDraft(key: string, patch: Partial<DraftItem>) {
    setDraftItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  }

  function pickSku(item: DraftItem, skuKey: string) {
    const sku = visibleSkus.find((s) => `${s.skuId || s.namaBarang}|${s.entitas}` === skuKey);
    if (!sku) return;
    const canonicalSatuan =
      unitOptions.find((u) => u.toLowerCase() === (sku.satuan || '').trim().toLowerCase()) ||
      sku.satuan ||
      'Pcs';
    updateDraft(item.key, {
      skuKey,
      skuId: sku.skuId || '',
      skuName: sku.namaBarang,
      satuan: canonicalSatuan,
    });
  }

  async function handleSubmit() {
    setBanner(null);
    setCreatedDo(null);
    if (!outletId) {
      setBanner({ type: 'error', text: 'Pilih outlet terlebih dahulu.' });
      return;
    }
    const items = draftItems.filter((i) => i.skuName);
    if (!items.length) {
      setBanner({ type: 'error', text: 'Pilih minimal satu barang.' });
      return;
    }
    for (const it of items) {
      if (!(Number(it.qty) > 0)) {
        setBanner({ type: 'error', text: `Kuantitas ${it.skuName} harus lebih dari 0.` });
        return;
      }
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/order-outlet/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outletId,
          catatan: catatan.trim(),
          items: items.map((i) => ({
            skuId: i.skuId,
            skuName: i.skuName,
            satuan: i.satuan,
            qtyOrder: Number(i.qty),
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal mengirim order');
      setCreatedDo(data);
      setBanner({
        type: 'success',
        text: `Order berhasil dikirim. Nomor DO: ${data.doNumber} — menunggu diproses admin gudang.`,
      });
      setDraftItems([newDraftItem()]);
      setCatatan('');
      loadDos();
    } catch (e: any) {
      setBanner({ type: 'error', text: e.message || 'Gagal mengirim order' });
    } finally {
      setSubmitting(false);
    }
  }

  const filteredDos = myDos.filter((d) => {
    const t = search.trim().toLowerCase();
    if (!t) return true;
    return (
      d.doNumber.toLowerCase().includes(t) || d.outletNama.toLowerCase().includes(t)
    );
  });

  return (
    <div className="p-6 space-y-6 max-w-[1200px] mx-auto">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <PackagePlus className="h-6 w-6 text-primary" /> Order Outlet
        </h1>
      </div>

      {banner && (
        <div
          className={`flex items-center gap-2 p-3 rounded-lg border text-sm ${
            banner.type === 'error'
              ? 'bg-destructive/10 border-destructive/20 text-destructive'
              : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600'
          }`}
        >
          {banner.type === 'error' ? (
            <AlertTriangle className="h-4 w-4 flex-shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Request Order Barang</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2 max-w-md">
            <Label>Outlet</Label>
            <Select value={outletId} onValueChange={setOutletId} disabled={isOutletRole && outlets.length === 1}>
              <SelectTrigger>
                <SelectValue placeholder="Pilih outlet" />
              </SelectTrigger>
              <SelectContent>
                {outlets
                  .filter((o) => o.aktif)
                  .map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.namaOutlet} ({o.entitas})
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-3">
            {draftItems.map((item, idx) => (
              <div key={item.key} className="grid grid-cols-12 gap-2 items-end">
                <div className="col-span-12 md:col-span-7 space-y-1">
                  <Label className="text-xs">Pilih Barang {idx === 0 && '*'}</Label>
                  <Select value={item.skuKey} onValueChange={(v) => pickSku(item, v)}>
                    <SelectTrigger>
                      <SelectValue placeholder="Pilih nama barang" />
                    </SelectTrigger>
                    <SelectContent className="max-h-64">
                      {visibleSkus.map((s) => {
                        const key = `${s.skuId || s.namaBarang}|${s.entitas}`;
                        return (
                          <SelectItem key={key} value={key}>
                            {s.namaBarang} <span className="text-xs text-muted-foreground">({s.satuan})</span>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-5 md:col-span-3 space-y-1">
                  <Label className="text-xs">Kuantitas</Label>
                  <Input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="0"
                    value={item.qty}
                    onChange={(e) => updateDraft(item.key, { qty: e.target.value })}
                  />
                </div>
                <div className="col-span-4 md:col-span-1 space-y-1">
                  <Label className="text-xs">Satuan</Label>
                  <Select
                    value={item.satuan}
                    onValueChange={(v) => updateDraft(item.key, { satuan: v })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Satuan" />
                    </SelectTrigger>
                    <SelectContent>
                      {(item.satuan && !unitOptions.includes(item.satuan)
                        ? [item.satuan, ...unitOptions]
                        : unitOptions
                      ).map((u) => (
                        <SelectItem key={u} value={u}>
                          {u}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-3 md:col-span-1 flex justify-end pb-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={draftItems.length === 1}
                    onClick={() => setDraftItems((p) => p.filter((i) => i.key !== item.key))}
                    aria-label="Hapus item"
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setDraftItems((p) => [...p, newDraftItem()])}
            className="gap-1.5"
          >
            <Plus className="h-4 w-4" /> Tambah Order Lainnya
          </Button>

          <div className="space-y-2">
            <Label>Catatan (opsional)</Label>
            <Textarea value={catatan} onChange={(e) => setCatatan(e.target.value)} rows={2} placeholder="Catatan untuk gudang" />
          </div>

          <Button onClick={handleSubmit} disabled={submitting || !outletId} className="gap-2 font-semibold">
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackagePlus className="h-4 w-4" />}
            {submitting ? 'Mengirim Order...' : 'Submit Order'}
          </Button>

          {createdDo && (
            <p className="text-sm text-muted-foreground">
              DO terakhir: <span className="font-mono font-bold text-foreground">{createdDo.doNumber}</span> — status {createdDo.status}
            </p>
          )}
        </CardContent>
      </Card>

      {/* DO Saya */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <CardTitle className="text-base">{isOutletRole ? 'Request Order Saya' : 'Semua Request Order'}</CardTitle>
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Cari nomor DO / outlet..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 w-56"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {listLoading ? (
            <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
          ) : filteredDos.length === 0 ? (
            <div className="text-center py-10 text-sm text-muted-foreground">Belum ada DO.</div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Nomor DO</TableHead>
                  <TableHead>Tanggal</TableHead>
                  <TableHead>Outlet</TableHead>
                  <TableHead className="text-right">Total Qty</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {filteredDos.map((d) => (
                    <TableRow key={d.id} className="cursor-pointer hover:bg-accent/50" onClick={() => { setSelectedDo(d); setDetailOpen(true); }}>
                      <TableCell className="font-mono font-semibold text-primary">{d.doNumber}</TableCell>
                      <TableCell>{d.createdAt ? d.createdAt.slice(0, 10) : '-'}</TableCell>
                      <TableCell>{d.outletNama} <span className="text-muted-foreground">({d.entitas})</span></TableCell>
                      <TableCell className="text-right">{d.totalQty.toLocaleString('id-ID')}</TableCell>
                      <TableCell>
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${DO_PILL[d.status] || DO_PILL.MENUNGGU}`}>
                          {d.status}
                        </span>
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
        <DialogContent className="sm:max-w-[640px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-mono">{selectedDo?.doNumber}</DialogTitle>
            <DialogDescription>
              {selectedDo?.outletNama} ({selectedDo?.entitas}) • {selectedDo?.createdAt?.slice(0, 10)} • Status: {selectedDo?.status}
            </DialogDescription>
          </DialogHeader>
          {selectedDo && (
            <Table>
              <TableHeader><TableRow>
                <TableHead>Nama Barang</TableHead>
                <TableHead className="text-right">Kuantitas</TableHead>
                <TableHead>Satuan</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {selectedDo.items.map((it) => (
                  <TableRow key={`${it.skuName}-${it.satuan}`}>
                    <TableCell className="font-medium">{it.skuName}</TableCell>
                    <TableCell className="text-right">{it.qtyOrder.toLocaleString('id-ID')}</TableCell>
                    <TableCell>{it.satuan}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {selectedDo?.catatan && (
            <p className="text-sm text-muted-foreground">Catatan: {selectedDo.catatan}</p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
