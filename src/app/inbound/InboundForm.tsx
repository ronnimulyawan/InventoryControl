'use client';

import { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2, ArrowLeft, Check, AlertCircle, PackageOpen, Info } from 'lucide-react';
import Link from 'next/link';
import { useEntity } from '@/hooks/useEntity';
import { useSession } from 'next-auth/react';
import { useNativeApp } from '@/hooks/useNativeApp';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { jakartaDateKey } from '@/lib/opname-daily';
import { ENTITY_COLORS } from '@/lib/constants';
import { redirectToLoginIfUnauthorized } from '@/lib/client-auth';

export default function InboundForm() {
  const { entity, badge } = useEntity();
  const { data: session } = useSession();
  const isNativeApp = useNativeApp();
  const role = (session?.user as { role?: string } | undefined)?.role;
  // Hanya Super Admin, Admin Warehouse, dan role Inbound yang boleh
  // mengisi & mengirim data penerimaan. Role lain terkunci (read-only).
  const canSubmitInbound =
    role === 'super-admin' || role === 'admin-warehouse' || role === 'inbound';

  // Di aplikasi Android halaman Inbound tidak dapat digeser (scroll) naik/turun;
  // hanya daftar pilihan SKU (dropdown) yang dapat di-scroll.
  useEffect(() => {
    if (!isNativeApp) return;
    const prevHtml = document.documentElement.style.overflow;
    const prevBody = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = prevHtml;
      document.body.style.overflow = prevBody;
    };
  }, [isNativeApp]);

  const [skuList, setSkuList] = useState<Array<{ skuId: string; namaBarang: string; entitas: string }>>([]);
  const [selectedSku, setSelectedSku] = useState('');
  const [nomorSJ, setNomorSJ] = useState('');
  const [qty, setQty] = useState('');
  const [tanggalInbound, setTanggalInbound] = useState('');
  const [remarks, setRemarks] = useState('');
  const [poNumber, setPoNumber] = useState('');

  const [loadingSkus, setLoadingSkus] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadSkus = useCallback(async (silent = false) => {
    if (!silent) setLoadingSkus(true);
    try {
      const ent = entity === 'ALL' ? '' : entity;
      const res = await fetch(`/api/sku?action=names${ent ? `&ent=${ent}` : ''}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : [];
        setSkuList(list);
        setSelectedSku((prev) => {
          if (prev && list.some((s: any) => (s.namaBarang || s) === prev)) return prev;
          return list[0]?.namaBarang || list[0] || '';
        });
      } else if (!silent) {
        setSkuList([]);
        setSelectedSku('');
      }
    } catch (err) {
      console.error('Failed to load SKUs:', err);
    } finally {
      if (!silent) setLoadingSkus(false);
    }
  }, [entity]);

  // Load SKU list for the active entity
  useEffect(() => {
    setTanggalInbound(jakartaDateKey());
    loadSkus();
  }, [loadSkus]);

  // Sinkron realtime daftar SKU agar sama dengan master/inventory terbaru.
  useRealtimeSync(() => loadSkus(true), { intervalMs: 3000 });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmitInbound) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!isNativeApp && !nomorSJ.trim()) {
      setErrorMessage('Nomor Surat Jalan (SJ) wajib diisi.');
      return;
    }
    if (!selectedSku) {
      setErrorMessage('Pilih Nama Barang terlebih dahulu.');
      return;
    }
    const qtyNum = Number(qty);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      setErrorMessage('Kuantitas harus berupa angka lebih dari 0.');
      return;
    }
    if (entity === 'ALL') {
      setErrorMessage('Pilih entitas spesifik (BBB atau BBT) di sidebar sebelum mencatat penerimaan.');
      return;
    }

    // Di aplikasi Android kolom Nomor SJ disembunyikan — buat nomor SJ
    // otomatis agar pencatatan penerimaan tetap valid.
    const sjToUse =
      isNativeApp && !nomorSJ.trim()
        ? `AUTO-${tanggalInbound || new Date().toISOString().slice(0, 10)}-${Date.now().toString().slice(-6)}`
        : nomorSJ.trim();

    setSubmitting(true);
    try {
      const res = await fetch('/api/inbound/stage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entitas: entity,
          namaBarang: selectedSku,
          totalQty: qtyNum,
          nomorSJ: sjToUse,
          tanggalInbound,
          remarks: remarks.trim(),
          poNumber: poNumber.trim().toUpperCase(),
        }),
      });
      const result = await res.json().catch(() => ({}));
      if (redirectToLoginIfUnauthorized(res)) return;
      if (!res.ok) {
        throw new Error(result.error || 'Gagal mencatat penerimaan inbound.');
      }
      setSuccessMessage(
        result.message || `Diterima di ${result.stageRackId} (${result.entitas}): ${result.qty} unit ${result.skuName}.`
      );
      setNomorSJ('');
      setQty('');
      setRemarks('');
      setPoNumber('');
    } catch (err: any) {
      setErrorMessage(err.message || 'Terjadi kesalahan sistem.');
    } finally {
      setSubmitting(false);
    }
  };

  const entityLabel = entity === 'ALL' ? 'Semua Entitas' : entity;
  const entityBadgeColor = ENTITY_COLORS[entity as 'BBB' | 'BBT' | 'ALL'] || ENTITY_COLORS.ALL;
  const stageHint =
    entity === 'BBB'
      ? 'Barang BBB akan otomatis masuk ke Stage-12.'
      : entity === 'BBT'
        ? 'Barang BBT akan otomatis masuk ke Stage-11.'
        : 'Pilih entitas BBB atau BBT di sidebar — barang akan masuk ke Stage sesuai entitasnya (BBB → Stage-12, BBT → Stage-11).';

  return (
    <div
      className={isNativeApp ? 'bg-background overflow-hidden touch-none' : 'min-h-screen bg-background'}
      style={
        isNativeApp
          ? {
              height:
                'calc(100dvh - 9rem - var(--safe-top) - var(--safe-bottom))',
              overscrollBehavior: 'none',
            }
          : undefined
      }
    >
      <div className={`container mx-auto max-w-3xl ${isNativeApp ? 'h-full flex flex-col px-3 py-2' : 'px-4 py-6'}`}>
        <div className={`flex items-center gap-4 ${isNativeApp ? 'mb-2' : 'mb-6'}`}>
          <Link href="/">
            <Button variant="outline" size="icon">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <h1 className={`font-bold tracking-tight ${isNativeApp ? 'text-xl' : 'text-2xl'}`}>Inbound</h1>
          </div>
          <span className={`ml-auto inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${entityBadgeColor.badge}`}>
            Inbound — {entityLabel}
          </span>
        </div>

        {!isNativeApp && (
          <div className="mb-4 p-3 rounded-md bg-primary/10 border border-primary/20 flex items-center gap-2 text-sm">
            <Info className="h-4 w-4 flex-shrink-0 text-primary" />
            <span>{stageHint} Pemindahan ke rak tujuan dan pengisian tanggal kedaluwarsa dilakukan Stockkeeper di halaman Staging Inbound.</span>
          </div>
        )}

        {errorMessage && (
          <div className={`${isNativeApp ? 'mb-2 p-2' : 'mb-4 p-4'} rounded-md bg-destructive/10 border border-destructive/20 flex items-center gap-3 text-destructive`}>
            <AlertCircle className="h-5 w-5 flex-shrink-0" />
            <span className="text-sm">{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className={`${isNativeApp ? 'mb-2 p-2' : 'mb-4 p-4'} rounded-md bg-green-500/10 border border-green-500/20 flex items-center gap-3 text-green-700`}>
            <Check className="h-5 w-5 flex-shrink-0" />
            <span className="text-sm">{successMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className={isNativeApp ? 'flex-1 min-h-0' : undefined}>
          <Card>
            <CardHeader className={isNativeApp ? 'p-3 pb-1' : undefined}>
              <CardTitle className={`${isNativeApp ? 'text-base' : 'text-lg'} flex items-center gap-2`}>
                <PackageOpen className="h-5 w-5" /> Data Penerimaan
              </CardTitle>
            </CardHeader>
            <CardContent className={isNativeApp ? 'p-3 pt-0 space-y-2' : 'space-y-4'}>
              <div className={`grid ${isNativeApp ? 'grid-cols-1 gap-2' : 'grid-cols-1 sm:grid-cols-2 gap-4'}`}>
                {!isNativeApp && (
                  <div className="space-y-2">
                    <Label htmlFor="sj">Nomor Surat Jalan (SJ) *</Label>
                    <Input
                      id="sj"
                      placeholder="Contoh: SJ-2026/XII/001"
                      value={nomorSJ}
                      onChange={(e) => setNomorSJ(e.target.value)}
                      required
                      disabled={!canSubmitInbound}
                    />
                  </div>
                )}
                <div className={isNativeApp ? 'space-y-1' : 'space-y-2'}>
                  <Label htmlFor="tgl-inbound">Tanggal Penerimaan *</Label>
                  <Input
                    id="tgl-inbound"
                    type="date"
                    value={tanggalInbound}
                    onChange={(e) => setTanggalInbound(e.target.value)}
                    required
                    disabled={!canSubmitInbound}
                  />
                </div>
              </div>

              <div className={isNativeApp ? 'space-y-1' : 'space-y-2'}>
                <Label htmlFor="sku">Nama Barang (SKU) *</Label>
                {loadingSkus ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
                    <Loader2 className="h-4 w-4 animate-spin" /> Memuat daftar SKU...
                  </div>
                ) : (
                  <Select
                    value={selectedSku}
                    onValueChange={setSelectedSku}
                    disabled={!canSubmitInbound}
                  >
                    <SelectTrigger id="sku" disabled={!canSubmitInbound}>
                      <SelectValue placeholder="Pilih Nama Barang" />
                    </SelectTrigger>
                    <SelectContent className="max-h-60">
                      <SelectItem value="" disabled>
                        Pilih Nama Barang
                      </SelectItem>
                      {skuList.map((skuItem) => (
                        <SelectItem key={skuItem.skuId} value={skuItem.namaBarang}>
                          {skuItem.namaBarang}
                          {skuItem.entitas && <span className="ml-2 text-xs text-muted-foreground">({skuItem.entitas})</span>}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>

              <div className={`grid ${isNativeApp ? 'grid-cols-1 gap-2' : 'grid-cols-1 sm:grid-cols-2 gap-4'}`}>
                <div className={isNativeApp ? 'space-y-1' : 'space-y-2'}>
                  <Label htmlFor="qty">Kuantitas *</Label>
                  <Input
                    id="qty"
                    type="number"
                    min={0}
                    step="any"
                    placeholder="0"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    required
                    disabled={!canSubmitInbound}
                  />
                </div>
                {!isNativeApp && (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="remarks">Catatan (opsional)</Label>
                      <Input
                        id="remarks"
                        placeholder="Keterangan tambahan"
                        value={remarks}
                        onChange={(e) => setRemarks(e.target.value)}
                        disabled={!canSubmitInbound}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="poNumber">Nomor PO (opsional)</Label>
                      <Input
                        id="poNumber"
                        placeholder="Cth: PO-261213-000001"
                        value={poNumber}
                        onChange={(e) => setPoNumber(e.target.value)}
                        disabled={!canSubmitInbound}
                      />
                      <p className="text-xs text-muted-foreground">
                        Isi bila barang ini untuk PO Purchasing — dipakai Actual Order.
                      </p>
                    </div>
                  </>
                )}
              </div>

              <Button
                type="submit"
                className={`w-full font-semibold ${isNativeApp ? 'py-4 text-sm' : 'text-base py-6'}`}
                disabled={
                  !canSubmitInbound ||
                  submitting ||
                  !selectedSku ||
                  (!isNativeApp && !nomorSJ.trim()) ||
                  !(Number(qty) > 0)
                }
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin mr-2" />
                    Menyimpan ke Stage...
                  </>
                ) : (
                  `Terima & Masukkan ke ${entity === 'BBB' ? 'Stage-12' : entity === 'BBT' ? 'Stage-11' : 'Stage'}`
                )}
              </Button>
            </CardContent>
          </Card>
        </form>
      </div>
    </div>
  );
}
