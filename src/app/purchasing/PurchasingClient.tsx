'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  ShoppingCart,
  Plus,
  Trash2,
  Download,
  Printer,
  Search,
  Loader2,
  FileSpreadsheet,
  AlertTriangle,
  CheckCircle2,
  Pencil,
  Warehouse,
  Building2,
  ClipboardList,
  History,
  BarChart3,
  ListOrdered,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import type { Vendor, GudangDest, PurchaseOrder, PurchasingReport } from '@/lib/purchasing';
import { downloadWorkbook } from '@/lib/download-xlsx';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';

type Tab = 'buat' | 'list' | 'riwayat' | 'actual' | 'report' | 'vendor' | 'gudang';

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
  entitas: string;
  qty: string;
  harga: string;
}

function todayJakarta(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function formatRp(n: number): string {
  return `Rp ${Math.round(n || 0).toLocaleString('id-ID')}`;
}

const STATUS_PILL: Record<string, string> = {
  DRAFT: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  TERKIRIM: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  DITERIMA_SEBAGIAN: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  DITERIMA_PENUH: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
};

const RECEIPT_PILL: Record<string, string> = {
  BELUM: 'bg-slate-500/20 text-slate-300 border-slate-500/40',
  KURANG: 'bg-red-500/20 text-red-300 border-red-500/40',
  PAS: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  LEBIH: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
};

function newDraftItem(): DraftItem {
  return {
    key: Math.random().toString(36).slice(2, 10),
    skuKey: '',
    skuId: '',
    skuName: '',
    satuan: 'Pcs',
    entitas: '',
    qty: '',
    harga: '',
  };
}

export default function PurchasingClient() {
  const { data: session } = useSession();
  const role = (session?.user as any)?.role as string | undefined;
  const isSuperAdmin = role === 'super-admin';

  const [tab, setTab] = useState<Tab>('buat');
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [gudangs, setGudangs] = useState<GudangDest[]>([]);
  const [skuOptions, setSkuOptions] = useState<SkuOption[]>([]);

  // --- List PO ---
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [listQuery, setListQuery] = useState('');
  const [listStatus, setListStatus] = useState('');
  const [listLoading, setListLoading] = useState(false);
  const [selectedPo, setSelectedPo] = useState<PurchaseOrder | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  // --- Buat PO ---
  const [vendorId, setVendorId] = useState('');
  const [gudangId, setGudangId] = useState('');
  const [catatan, setCatatan] = useState('');
  const [sendEmail, setSendEmail] = useState(true);
  const [draftItems, setDraftItems] = useState<DraftItem[]>([newDraftItem()]);
  const [creating, setCreating] = useState(false);
  const [createdPo, setCreatedPo] = useState<PurchaseOrder | null>(null);

  // --- Riwayat ---
  const [histFrom, setHistFrom] = useState(() => todayJakarta());
  const [histTo, setHistTo] = useState(() => todayJakarta());
  const [histRows, setHistRows] = useState<PurchaseOrder[]>([]);
  const [histLoading, setHistLoading] = useState(false);

  // --- Actual Order ---
  const [actualPoNumber, setActualPoNumber] = useState('');
  const [actualPo, setActualPo] = useState<PurchaseOrder | null>(null);

  // --- Report ---
  const [repFrom, setRepFrom] = useState(() => `${todayJakarta().slice(0, 7)}-01`);
  const [repTo, setRepTo] = useState(() => todayJakarta());
  const [report, setReport] = useState<PurchasingReport | null>(null);
  const [repLoading, setRepLoading] = useState(false);

  // --- Vendor form ---
  const [vEditId, setVEditId] = useState<string | null>(null);
  const [vNama, setVNama] = useState('');
  const [vAlamat, setVAlamat] = useState('');
  const [vHp, setVHp] = useState('');
  const [vEmail, setVEmail] = useState('');
  const [vPic, setVPic] = useState('');
  const [vSaving, setVSaving] = useState(false);

  // --- Gudang form ---
  const [gEditId, setGEditId] = useState<string | null>(null);
  const [gNama, setGNama] = useState('');
  const [gAlamat, setGAlamat] = useState('');
  const [gKota, setGKota] = useState('');
  const [gSaving, setGSaving] = useState(false);

  const showError = (text: string) => setBanner({ type: 'error', text });
  const showSuccess = (text: string) => setBanner({ type: 'success', text });

  const loadMaster = useCallback(async () => {
    try {
      const [vRes, gRes, sRes] = await Promise.all([
        fetch('/api/purchasing/vendors', { cache: 'no-store' }),
        fetch('/api/purchasing/gudang', { cache: 'no-store' }),
        fetch('/api/sku?action=names', { cache: 'no-store' }),
      ]);
      const vJson = await vRes.json().catch(() => null);
      if (!vRes.ok) {
        showError(vJson?.error || 'Gagal memuat data vendor.');
      } else {
        setVendors(Array.isArray(vJson) ? vJson : []);
      }
      const gJson = await gRes.json().catch(() => null);
      if (gRes.ok && Array.isArray(gJson)) setGudangs(gJson);
      if (sRes.ok) {
        const skus = await sRes.json().catch(() => []);
        if (Array.isArray(skus)) setSkuOptions(skus);
      }
    } catch {
      showError('Gagal menghubungi server purchasing.');
    }
  }, []);

  const loadOrders = useCallback(async (silent = false) => {
    if (!silent) setListLoading(true);
    try {
      const params = new URLSearchParams();
      if (listQuery.trim()) params.set('q', listQuery.trim());
      if (listStatus) params.set('status', listStatus);
      const res = await fetch(`/api/purchasing/orders?${params.toString()}`, {
        cache: 'no-store',
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        if (!silent) showError(json?.error || 'Gagal memuat daftar PO.');
      } else {
        setOrders(Array.isArray(json) ? json : []);
      }
    } catch {
      if (!silent) showError('Gagal memuat daftar PO.');
    } finally {
      if (!silent) setListLoading(false);
    }
  }, [listQuery, listStatus]);

  useEffect(() => {
    loadMaster();
    loadOrders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useRealtimeSync(() => loadOrders(true), { intervalMs: 3000, enabled: !!session?.user });

  const openDetail = async (po: PurchaseOrder) => {
    setSelectedPo(po);
    setDetailOpen(true);
    try {
      const res = await fetch(`/api/purchasing/orders/${encodeURIComponent(po.poNumber)}`);
      if (res.ok) setSelectedPo(await res.json());
    } catch {
      // pakai data dari daftar
    }
  };

  // ---- Buat PO -------------------------------------------------------------
  const draftTotalQty = draftItems.reduce((s, i) => s + (Number(i.qty) || 0), 0);
  const draftTotalNilai = draftItems.reduce(
    (s, i) => s + (Number(i.qty) || 0) * (Number(i.harga) || 0),
    0
  );

  function updateDraft(key: string, patch: Partial<DraftItem>) {
    setDraftItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  }

  function pickSku(item: DraftItem, skuKey: string) {
    const sku = skuOptions.find((s) => `${s.skuId || s.namaBarang}|${s.entitas}` === skuKey);
    if (!sku) return;
    updateDraft(item.key, {
      skuKey,
      skuId: sku.skuId || '',
      skuName: sku.namaBarang,
      satuan: sku.satuan || 'Pcs',
      entitas: sku.entitas || '',
    });
  }

  async function handleCreatePo() {
    setBanner(null);
    setCreatedPo(null);
    if (!vendorId) return showError('Pilih vendor penerima PO terlebih dahulu.');
    if (!gudangId) return showError('Pilih gudang tujuan terlebih dahulu.');
    const items = draftItems.filter((i) => i.skuName);
    if (!items.length) return showError('Tambahkan minimal satu item barang.');
    for (const it of items) {
      if (!(Number(it.qty) > 0)) return showError(`Qty item ${it.skuName} harus lebih dari 0.`);
      if (!(Number(it.harga) >= 0)) return showError(`Harga item ${it.skuName} tidak valid.`);
    }
    setCreating(true);
    try {
      const res = await fetch('/api/purchasing/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendorId,
          gudangId,
          catatan: catatan.trim(),
          sendEmail,
          items: items.map((i) => ({
            skuId: i.skuId,
            skuName: i.skuName,
            satuan: i.satuan,
            qtyOrder: Number(i.qty),
            hargaSatuan: Number(i.harga),
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal membuat PO');
      setCreatedPo(data);
      showSuccess(
        `PO ${data.poNumber} dibuat. Email: ${data.emailStatus === 'TERKIRIM' ? 'terkirim ke vendor' : 'belum terkirim — lihat catatan pada detail PO'}.`
      );
      setDraftItems([newDraftItem()]);
      setCatatan('');
      loadOrders();
    } catch (e: any) {
      showError(e.message || 'Gagal membuat PO');
    } finally {
      setCreating(false);
    }
  }

  // ---- Excel & Print -------------------------------------------------------
  function downloadPoExcel(po: PurchaseOrder) {
    try {
    const aoa: any[][] = [
      ['PURCHASE ORDER', po.poNumber],
      ['Tanggal', po.tanggalPo],
      ['Vendor', po.vendorNama],
      ['Alamat Vendor', po.vendorAlamat],
      ['HP Vendor', po.vendorHp],
      ['Email Vendor', po.vendorEmail],
      ['Gudang Tujuan', po.gudangNama],
      ['Dibuat Oleh', po.dibuatOleh],
      ['Status', po.derivedStatus],
      ['Catatan', po.catatan],
      [],
      ['No', 'Nama Barang', 'Qty', 'Satuan', 'Harga Satuan', 'Subtotal', 'Diterima', 'Selisih', 'Status Terima'],
      ...po.items.map((it, i) => [
        i + 1,
        it.skuName,
        it.qtyOrder,
        it.satuan,
        it.hargaSatuan,
        it.subtotal,
        it.qtyReceived,
        it.selisih,
        it.receiptStatus,
      ]),
      [],
      ['TOTAL', '', po.totalQty, '', '', po.totalNilai, po.totalReceivedQty],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, po.poNumber);
    downloadWorkbook(wb, `${po.poNumber}.xlsx`);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : 'Gagal mengunduh Excel PO');
    }
  }

  function handlePrintPo(po: PurchaseOrder) {
    setSelectedPo(po);
    setDetailOpen(false);
    setTimeout(() => window.print(), 350);
  }

  // ---- Riwayat -------------------------------------------------------------
  async function loadHistory() {
    setHistLoading(true);
    try {
      const res = await fetch(
        `/api/purchasing/orders?from=${histFrom}&to=${histTo}&limit=1000`
      );
      const json = await res.json().catch(() => null);
      if (!res.ok) showError(json?.error || 'Gagal memuat riwayat PO.');
      else setHistRows(Array.isArray(json) ? json : []);
    } catch {
      showError('Gagal memuat riwayat PO.');
    } finally {
      setHistLoading(false);
    }
  }

  function downloadHistoryExcel() {
    try {
    const data = histRows.map((po, i) => ({
      No: i + 1,
      'Nomor PO': po.poNumber,
      Tanggal: po.tanggalPo,
      Vendor: po.vendorNama,
      Gudang: po.gudangNama,
      'Total Qty': po.totalQty,
      'Qty Diterima': po.totalReceivedQty,
      'Total Nilai': po.totalNilai,
      Status: po.derivedStatus,
      Email: po.emailStatus,
      'Dibuat Oleh': po.dibuatOleh,
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Riwayat PO');
    downloadWorkbook(wb, `RiwayatPO-${histFrom}_sd_${histTo}.xlsx`);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : 'Gagal mengunduh riwayat PO');
    }
  }

  // ---- Actual Order --------------------------------------------------------
  async function loadActual(poNumber: string) {
    if (!poNumber) {
      setActualPo(null);
      return;
    }
    try {
      const res = await fetch(`/api/purchasing/orders/${encodeURIComponent(poNumber)}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) showError(json?.error || 'Gagal memuat actual order.');
      else setActualPo(json);
    } catch {
      showError('Gagal memuat actual order.');
    }
  }

  // ---- Report --------------------------------------------------------------
  async function loadReport() {
    setRepLoading(true);
    try {
      const res = await fetch(`/api/purchasing/report?from=${repFrom}&to=${repTo}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) showError(json?.error || 'Gagal memuat report purchasing.');
      else setReport(json);
    } catch {
      showError('Gagal memuat report purchasing.');
    } finally {
      setRepLoading(false);
    }
  }

  function downloadReportExcel() {
    if (!report) return;
    try {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        report.perVendor.map((v, i) => ({
          No: i + 1,
          Vendor: v.nama,
          'Jumlah PO': v.totalPo,
          'Total Qty': v.totalQty,
          'Total Nilai': v.totalNilai,
        }))
      ),
      'Per Vendor'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        report.perGudang.map((g, i) => ({
          No: i + 1,
          Gudang: g.nama,
          'Jumlah PO': g.totalPo,
          'Total Qty': g.totalQty,
          'Total Nilai': g.totalNilai,
        }))
      ),
      'Per Gudang'
    );
    downloadWorkbook(wb, `ReportPurchasing-${repFrom}_sd_${repTo}.xlsx`);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : 'Gagal mengunduh report purchasing');
    }
  }

  // ---- Vendor CRUD ---------------------------------------------------------
  function resetVendorForm() {
    setVEditId(null);
    setVNama('');
    setVAlamat('');
    setVHp('');
    setVEmail('');
    setVPic('');
  }

  async function handleSaveVendor() {
    if (!vNama.trim()) return showError('Nama vendor wajib diisi.');
    setVSaving(true);
    try {
      const res = await fetch('/api/purchasing/vendors', {
        method: vEditId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: vEditId || undefined,
          namaVendor: vNama.trim(),
          alamatLengkap: vAlamat.trim(),
          nomorHp: vHp.trim(),
          email: vEmail.trim(),
          penanggungJawab: vPic.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan vendor');
      showSuccess('Vendor tersimpan.');
      resetVendorForm();
      loadMaster();
    } catch (e: any) {
      showError(e.message || 'Gagal menyimpan vendor');
    } finally {
      setVSaving(false);
    }
  }

  async function handleDeleteVendor(v: Vendor) {
    if (!window.confirm(`Hapus/nonaktifkan vendor ${v.namaVendor}?`)) return;
    try {
      const res = await fetch(`/api/purchasing/vendors?id=${encodeURIComponent(v.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus vendor');
      showSuccess(data.message || 'Vendor dihapus.');
      loadMaster();
    } catch (e: any) {
      showError(e.message || 'Gagal menghapus vendor');
    }
  }

  // ---- Gudang CRUD (Super Admin) -------------------------------------------
  function resetGudangForm() {
    setGEditId(null);
    setGNama('');
    setGAlamat('');
    setGKota('');
  }

  async function handleSaveGudang() {
    if (!gNama.trim()) return showError('Nama gudang wajib diisi.');
    setGSaving(true);
    try {
      const res = await fetch('/api/purchasing/gudang', {
        method: gEditId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: gEditId || undefined,
          namaGudang: gNama.trim(),
          alamat: gAlamat.trim(),
          kota: gKota.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan gudang');
      showSuccess('Gudang tersimpan.');
      resetGudangForm();
      loadMaster();
    } catch (e: any) {
      showError(e.message || 'Gagal menyimpan gudang');
    } finally {
      setGSaving(false);
    }
  }

  async function handleDeleteGudang(g: GudangDest) {
    if (!window.confirm(`Hapus/nonaktifkan gudang ${g.namaGudang}?`)) return;
    try {
      const res = await fetch(`/api/purchasing/gudang?id=${encodeURIComponent(g.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus gudang');
      showSuccess(data.message || 'Gudang dihapus.');
      loadMaster();
    } catch (e: any) {
      showError(e.message || 'Gagal menghapus gudang');
    }
  }

  const tabs: Array<{ key: Tab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: 'buat', label: 'Request PO', icon: ShoppingCart },
    { key: 'list', label: 'List PO', icon: ListOrdered },
    { key: 'riwayat', label: 'Riwayat PO', icon: History },
    { key: 'actual', label: 'Actual Order', icon: ClipboardList },
    { key: 'report', label: 'Report', icon: BarChart3 },
    { key: 'vendor', label: 'Vendor', icon: Building2 },
    { key: 'gudang', label: 'Gudang', icon: Warehouse },
  ];

  const actualCounts = useMemo(() => {
    const c = { BELUM: 0, KURANG: 0, PAS: 0, LEBIH: 0 };
    if (actualPo) for (const it of actualPo.items) c[it.receiptStatus] += 1;
    return c;
  }, [actualPo]);

  return (
    <div className="p-6 space-y-6 max-w-[1600px] mx-auto">
      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #po-print-area,
          #po-print-area * {
            visibility: visible;
          }
          #po-print-area {
            position: absolute;
            inset: 0;
            display: block !important;
          }
        }
      `}</style>

      <div className="print:hidden">
        {/* Header */}
        <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <ShoppingCart className="h-6 w-6 text-primary" /> Purchasing
            </h1>
          </div>
        </div>

        {banner && (
          <div
            className={`mb-4 flex items-center gap-2 p-3 rounded-lg border text-sm ${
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
            <button className="ml-auto underline text-xs" onClick={() => setBanner(null)}>
              Tutup
            </button>
          </div>
        )}

        {/* Tabs */}
        <div className="flex gap-1 flex-wrap mb-5 rounded-xl border border-border bg-muted/30 p-1">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => {
                setTab(t.key);
                if (t.key === 'riwayat') loadHistory();
                if (t.key === 'report' && !report) loadReport();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                tab === t.key
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground hover:bg-accent/60'
              }`}
            >
              <t.icon className="h-4 w-4" /> {t.label}
            </button>
          ))}
        </div>

        {/* ============ REQUEST PO ============ */}
        {tab === 'buat' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Vendor Penerima PO *</Label>
                <Select value={vendorId} onValueChange={setVendorId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Pilih vendor" />
                  </SelectTrigger>
                  <SelectContent>
                    {vendors
                      .filter((v) => v.aktif)
                      .map((v) => (
                        <SelectItem key={v.id} value={v.id}>
                          {v.namaVendor} {v.email ? `• ${v.email}` : ''}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                {vendors.filter((v) => v.aktif).length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    Belum ada vendor aktif — tambahkan dulu di tab Vendor.
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label>Gudang Tujuan *</Label>
                <Select value={gudangId} onValueChange={setGudangId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Pilih gudang tujuan" />
                  </SelectTrigger>
                  <SelectContent>
                    {gudangs
                      .filter((g) => g.aktif)
                      .map((g) => (
                        <SelectItem key={g.id} value={g.id}>
                          {g.namaGudang}
                          {g.kota ? ` • ${g.kota}` : ''}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Item Pembelian</CardTitle>
                <CardDescription>Pilih barang dari daftar nama, isi kuantitas dan harga satuan.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {draftItems.map((item, idx) => (
                  <div key={item.key} className="grid grid-cols-12 gap-2 items-end">
                    <div className="col-span-12 md:col-span-5 space-y-1">
                      <Label className="text-xs">Nama Barang {idx === 0 && '*'}</Label>
                      <Select
                        value={item.skuKey}
                        onValueChange={(v) => pickSku(item, v)}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Pilih nama barang" />
                        </SelectTrigger>
                        <SelectContent className="max-h-64">
                          {skuOptions.map((s) => {
                            const key = `${s.skuId || s.namaBarang}|${s.entitas}`;
                            return (
                              <SelectItem key={key} value={key}>
                                {s.namaBarang} <span className="text-xs text-muted-foreground">({s.entitas} • {s.satuan})</span>
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="col-span-4 md:col-span-2 space-y-1">
                      <Label className="text-xs">Qty</Label>
                      <Input
                        type="number"
                        min={0}
                        step="any"
                        placeholder="0"
                        value={item.qty}
                        onChange={(e) => updateDraft(item.key, { qty: e.target.value })}
                      />
                    </div>
                    <div className="col-span-4 md:col-span-2 space-y-1">
                      <Label className="text-xs">Satuan</Label>
                      <Input value={item.satuan} onChange={(e) => updateDraft(item.key, { satuan: e.target.value })} />
                    </div>
                    <div className="col-span-3 md:col-span-2 space-y-1">
                      <Label className="text-xs">Harga Satuan (Rp)</Label>
                      <Input
                        type="number"
                        min={0}
                        step="any"
                        placeholder="0"
                        value={item.harga}
                        onChange={(e) => updateDraft(item.key, { harga: e.target.value })}
                      />
                    </div>
                    <div className="col-span-1 flex justify-end pb-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={draftItems.length === 1}
                        onClick={() =>
                          setDraftItems((prev) => prev.filter((i) => i.key !== item.key))
                        }
                        aria-label="Hapus item"
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                    <div className="col-span-12 text-right text-xs text-muted-foreground">
                      Subtotal: {formatRp((Number(item.qty) || 0) * (Number(item.harga) || 0))}
                    </div>
                  </div>
                ))}
                <div className="flex items-center justify-between flex-wrap gap-3 pt-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setDraftItems((p) => [...p, newDraftItem()])} className="gap-1.5">
                    <Plus className="h-4 w-4" /> Tambah Item
                  </Button>
                  <div className="text-sm">
                    Total Qty <span className="font-bold">{draftTotalQty.toLocaleString('id-ID')}</span> • Total Nilai{' '}
                    <span className="font-bold">{formatRp(draftTotalNilai)}</span>
                  </div>
                </div>
              </CardContent>
            </Card>

            <div className="space-y-2">
              <Label>Catatan (opsional)</Label>
              <Textarea value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Catatan untuk vendor / internal" rows={2} />
            </div>

            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={sendEmail}
                onChange={(e) => setSendEmail(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              Kirim surat PO otomatis ke email vendor saat PO dibuat
            </label>

            <Button
              onClick={handleCreatePo}
              disabled={creating || !vendorId || !gudangId}
              className="w-full sm:w-auto gap-2 font-semibold"
            >
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShoppingCart className="h-4 w-4" />}
              {creating ? 'Membuat PO...' : 'Buat PO & Kirim ke Vendor'}
            </Button>

            {createdPo && (
              <Card className="border-emerald-500/30 bg-emerald-500/5">
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-center gap-2 text-emerald-600 font-semibold">
                    <CheckCircle2 className="h-5 w-5" /> PO {createdPo.poNumber} berhasil dibuat
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Status: <span className="font-medium text-foreground">{createdPo.derivedStatus.replace(/_/g, ' ')}</span> •
                    Email vendor: <span className="font-medium text-foreground">{createdPo.emailStatus}</span>
                    {createdPo.emailNote ? ` — ${createdPo.emailNote}` : ''}
                  </p>
                  <div className="flex gap-2 flex-wrap">
                    <Button size="sm" variant="outline" onClick={() => downloadPoExcel(createdPo)} className="gap-1.5">
                      <FileSpreadsheet className="h-4 w-4" /> Download Excel
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => handlePrintPo(createdPo)} className="gap-1.5">
                      <Printer className="h-4 w-4" /> Cetak / Simpan PDF
                    </Button>
                    <Button size="sm" onClick={() => { setCreatedPo(null); setTab('list'); loadOrders(); }}>
                      Lihat Daftar PO
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {/* ============ LIST PO ============ */}
        {tab === 'list' && (
          <div className="space-y-4">
            <div className="flex gap-2 flex-wrap items-center">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Cari nomor PO / nama vendor..."
                  value={listQuery}
                  onChange={(e) => setListQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && loadOrders()}
                  className="pl-8"
                />
              </div>
              <Select value={listStatus || 'ALL'} onValueChange={(v) => setListStatus(v === 'ALL' ? '' : v)}>
                <SelectTrigger className="w-52">
                  <SelectValue placeholder="Semua proses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Semua Proses</SelectItem>
                  <SelectItem value="DRAFT">Draft (belum terkirim)</SelectItem>
                  <SelectItem value="TERKIRIM">Order Terkirim</SelectItem>
                  <SelectItem value="DITERIMA_SEBAGIAN">Diterima Sebagian</SelectItem>
                  <SelectItem value="DITERIMA_PENUH">Diterima Penuh</SelectItem>
                </SelectContent>
              </Select>
              <Button onClick={() => loadOrders()} disabled={listLoading} className="gap-1.5">
                {listLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Cari
              </Button>
            </div>

            {listLoading ? (
              <div className="flex justify-center py-14">
                <Loader2 className="h-7 w-7 animate-spin text-primary" />
              </div>
            ) : orders.length === 0 ? (
              <div className="text-center py-14 text-muted-foreground">
                <p className="font-medium">Belum ada PO.</p>
                <p className="text-sm mt-1">Buat PO pertama melalui tab Request PO.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-10 gap-3">
                {orders.map((po) => (
                  <button
                    key={po.id}
                    onClick={() => openDetail(po)}
                    className="text-left rounded-xl border border-border bg-card p-3 hover:border-primary/50 hover:shadow-md transition-all space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-1">
                      <span className="font-mono font-bold text-[13px] leading-tight">{po.poNumber}</span>
                    </div>
                    <div className="text-xs text-muted-foreground">{po.tanggalPo}</div>
                    <div className="text-xs font-medium truncate" title={po.vendorNama}>{po.vendorNama}</div>
                    <div className="text-[11px] text-muted-foreground truncate" title={po.gudangNama}>→ {po.gudangNama}</div>
                    <div className="text-xs">
                      {po.totalReceivedQty.toLocaleString('id-ID')} <span className="text-muted-foreground">/ {po.totalQty.toLocaleString('id-ID')} unit</span>
                    </div>
                    <div className="text-xs font-semibold">{formatRp(po.totalNilai)}</div>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${STATUS_PILL[po.derivedStatus] || STATUS_PILL.DRAFT}`}>
                      {po.derivedStatus.replace(/_/g, ' ')}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ============ RIWAYAT PO ============ */}
        {tab === 'riwayat' && (
          <div className="space-y-4">
            <div className="flex gap-2 flex-wrap items-end">
              <div className="space-y-1">
                <Label className="text-xs">Dari Tanggal</Label>
                <Input type="date" value={histFrom} onChange={(e) => setHistFrom(e.target.value)} className="w-44" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Sampai Tanggal</Label>
                <Input type="date" value={histTo} onChange={(e) => setHistTo(e.target.value)} className="w-44" />
              </div>
              <Button onClick={() => loadHistory()} disabled={histLoading} className="gap-1.5">
                {histLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Cari
              </Button>
              <Button variant="outline" onClick={downloadHistoryExcel} disabled={histRows.length === 0} className="gap-1.5">
                <Download className="h-4 w-4" /> Download Excel
              </Button>
            </div>
            {histLoading ? (
              <div className="flex justify-center py-12"><Loader2 className="h-7 w-7 animate-spin text-primary" /></div>
            ) : histRows.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground text-sm">Tidak ada PO pada rentang tanggal ini.</div>
            ) : (
              <Card>
                <CardContent className="p-0">
                  <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Nomor PO</TableHead>
                          <TableHead>Tanggal</TableHead>
                          <TableHead>Vendor</TableHead>
                          <TableHead>Gudang</TableHead>
                          <TableHead className="text-right">Qty Dipesan</TableHead>
                          <TableHead className="text-right">Qty Diterima</TableHead>
                          <TableHead className="text-right">Nilai</TableHead>
                          <TableHead>Email</TableHead>
                          <TableHead>Proses</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {histRows.map((po) => (
                          <TableRow key={po.id} className="cursor-pointer hover:bg-accent/50" onClick={() => openDetail(po)}>
                            <TableCell className="font-mono font-medium">{po.poNumber}</TableCell>
                            <TableCell>{po.tanggalPo}</TableCell>
                            <TableCell>{po.vendorNama}</TableCell>
                            <TableCell>{po.gudangNama}</TableCell>
                            <TableCell className="text-right">{po.totalQty.toLocaleString('id-ID')}</TableCell>
                            <TableCell className="text-right">{po.totalReceivedQty.toLocaleString('id-ID')}</TableCell>
                            <TableCell className="text-right">{formatRp(po.totalNilai)}</TableCell>
                            <TableCell>{po.emailStatus}</TableCell>
                            <TableCell>
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${STATUS_PILL[po.derivedStatus] || STATUS_PILL.DRAFT}`}>
                                {po.derivedStatus.replace(/_/g, ' ')}
                              </span>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {/* ============ ACTUAL ORDER ============ */}
        {tab === 'actual' && (
          <div className="space-y-4">
            <div className="flex gap-2 flex-wrap items-end">
              <div className="space-y-1 flex-1 min-w-[240px]">
                <Label className="text-xs">Pilih Nomor PO</Label>
                <Select
                  value={actualPoNumber}
                  onValueChange={(v) => {
                    setActualPoNumber(v);
                    loadActual(v);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Pilih PO untuk dibandingkan dengan penerimaan gudang" />
                  </SelectTrigger>
                  <SelectContent className="max-h-72">
                    {orders.map((po) => (
                      <SelectItem key={po.id} value={po.poNumber}>
                        {po.poNumber} • {po.vendorNama} • {po.tanggalPo}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button variant="outline" onClick={() => loadActual(actualPoNumber)} disabled={!actualPoNumber} className="gap-1.5">
                <Search className="h-4 w-4" /> Sinkronkan Ulang
              </Button>
            </div>

            {!actualPo ? (
              <div className="text-center py-12 text-muted-foreground text-sm">
                Pilih nomor PO — qty diterima diambil dari penerimaan Inbound (Stage) yang mencantumkan nomor PO tersebut.
              </div>
            ) : (
              <>
                <div className="flex gap-2 flex-wrap text-sm">
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full border bg-slate-500/10 border-slate-500/30">Belum diterima: {actualCounts.BELUM}</span>
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full border bg-red-500/10 border-red-500/30 text-red-400">Kurang: {actualCounts.KURANG}</span>
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full border bg-emerald-500/10 border-emerald-500/30 text-emerald-400">Pas: {actualCounts.PAS}</span>
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full border bg-sky-500/10 border-sky-500/30 text-sky-400">Lebih: {actualCounts.LEBIH}</span>
                  <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold border ${STATUS_PILL[actualPo.derivedStatus] || STATUS_PILL.DRAFT}`}>
                    {actualPo.derivedStatus.replace(/_/g, ' ')}
                  </span>
                </div>
                <Card>
                  <CardContent className="p-0">
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Nama Barang</TableHead>
                            <TableHead className="text-right">Qty Dipesan (PO)</TableHead>
                            <TableHead className="text-right">Qty Diterima (Inbound)</TableHead>
                            <TableHead className="text-right">Selisih (Diterima − Pesan)</TableHead>
                            <TableHead className="text-center">Keterangan</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {actualPo.items.map((it) => (
                            <TableRow key={`${it.skuName}-${it.satuan}`}>
                              <TableCell className="font-medium">
                                {it.skuName} <span className="text-muted-foreground text-xs">({it.satuan})</span>
                              </TableCell>
                              <TableCell className="text-right">{it.qtyOrder.toLocaleString('id-ID')}</TableCell>
                              <TableCell className="text-right">{it.qtyReceived.toLocaleString('id-ID')}</TableCell>
                              <TableCell
                                className={`text-right font-bold ${
                                  it.selisih < 0 ? 'text-red-400' : it.selisih > 0 ? 'text-sky-400' : 'text-emerald-400'
                                }`}
                              >
                                {it.selisih > 0 ? `+${it.selisih.toLocaleString('id-ID')}` : it.selisih.toLocaleString('id-ID')}
                              </TableCell>
                              <TableCell className="text-center">
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${RECEIPT_PILL[it.receiptStatus] || RECEIPT_PILL.BELUM}`}>
                                  {it.receiptStatus}
                                </span>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              </>
            )}
          </div>
        )}

        {/* ============ REPORT ============ */}
        {tab === 'report' && (
          <div className="space-y-4">
            <div className="flex gap-2 flex-wrap items-end">
              <div className="space-y-1">
                <Label className="text-xs">Dari Tanggal</Label>
                <Input type="date" value={repFrom} onChange={(e) => setRepFrom(e.target.value)} className="w-44" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Sampai Tanggal</Label>
                <Input type="date" value={repTo} onChange={(e) => setRepTo(e.target.value)} className="w-44" />
              </div>
              <Button onClick={loadReport} disabled={repLoading} className="gap-1.5">
                {repLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Tampilkan
              </Button>
              <Button variant="outline" onClick={downloadReportExcel} disabled={!report} className="gap-1.5">
                <Download className="h-4 w-4" /> Download Excel
              </Button>
            </div>

            {repLoading ? (
              <div className="flex justify-center py-12"><Loader2 className="h-7 w-7 animate-spin text-primary" /></div>
            ) : !report ? (
              <div className="text-center py-12 text-muted-foreground text-sm">Pilih rentang tanggal lalu tekan Tampilkan.</div>
            ) : (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <Card><CardContent className="p-4">
                    <p className="text-sm text-muted-foreground">Total PO</p>
                    <p className="text-2xl font-bold">{report.totalPo.toLocaleString('id-ID')}</p>
                  </CardContent></Card>
                  <Card><CardContent className="p-4">
                    <p className="text-sm text-muted-foreground">Total Qty Dipesan</p>
                    <p className="text-2xl font-bold">{report.totalQtyOrder.toLocaleString('id-ID')}</p>
                  </CardContent></Card>
                  <Card><CardContent className="p-4">
                    <p className="text-sm text-muted-foreground">Total Qty Diterima</p>
                    <p className="text-2xl font-bold">{report.totalQtyReceived.toLocaleString('id-ID')}</p>
                  </CardContent></Card>
                  <Card><CardContent className="p-4">
                    <p className="text-sm text-muted-foreground">Total Nilai Pembelian</p>
                    <p className="text-2xl font-bold">{formatRp(report.totalNilai)}</p>
                  </CardContent></Card>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <Card>
                    <CardHeader className="pb-2"><CardTitle className="text-base">Per Vendor</CardTitle></CardHeader>
                    <CardContent className="p-0">
                      <Table>
                        <TableHeader><TableRow>
                          <TableHead>Vendor</TableHead>
                          <TableHead className="text-right">PO</TableHead>
                          <TableHead className="text-right">Qty</TableHead>
                          <TableHead className="text-right">Nilai</TableHead>
                        </TableRow></TableHeader>
                        <TableBody>
                          {report.perVendor.length === 0 ? (
                            <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground py-6">Tidak ada data</TableCell></TableRow>
                          ) : report.perVendor.map((v) => (
                            <TableRow key={v.nama}>
                              <TableCell className="font-medium">{v.nama}</TableCell>
                              <TableCell className="text-right">{v.totalPo}</TableCell>
                              <TableCell className="text-right">{v.totalQty.toLocaleString('id-ID')}</TableCell>
                              <TableCell className="text-right">{formatRp(v.totalNilai)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2"><CardTitle className="text-base">Per Gudang Tujuan</CardTitle></CardHeader>
                    <CardContent className="p-0">
                      <Table>
                        <TableHeader><TableRow>
                          <TableHead>Gudang</TableHead>
                          <TableHead className="text-right">PO</TableHead>
                          <TableHead className="text-right">Qty</TableHead>
                          <TableHead className="text-right">Nilai</TableHead>
                        </TableRow></TableHeader>
                        <TableBody>
                          {report.perGudang.length === 0 ? (
                            <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground py-6">Tidak ada data</TableCell></TableRow>
                          ) : report.perGudang.map((g) => (
                            <TableRow key={g.nama}>
                              <TableCell className="font-medium">{g.nama}</TableCell>
                              <TableCell className="text-right">{g.totalPo}</TableCell>
                              <TableCell className="text-right">{g.totalQty.toLocaleString('id-ID')}</TableCell>
                              <TableCell className="text-right">{formatRp(g.totalNilai)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                </div>
              </>
            )}
          </div>
        )}

        {/* ============ VENDOR ============ */}
        {tab === 'vendor' && (
          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">{vEditId ? 'Ubah Vendor' : 'Tambah Vendor (Penerima PO)'}</CardTitle>
                <CardDescription>Data penerima PO: nama vendor, alamat lengkap, nomor HP, dan email tujuan pengiriman PO.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Nama Vendor *</Label>
                    <Input value={vNama} onChange={(e) => setVNama(e.target.value)} placeholder="Nama perusahaan vendor" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Email Penerima PO</Label>
                    <Input type="email" value={vEmail} onChange={(e) => setVEmail(e.target.value)} placeholder="purchasing@vendor.com" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Nomor HP / Telepon</Label>
                    <Input value={vHp} onChange={(e) => setVHp(e.target.value)} placeholder="08xxxxxxxxxx" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Penanggung Jawab</Label>
                    <Input value={vPic} onChange={(e) => setVPic(e.target.value)} placeholder="Nama PIC" />
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <Label className="text-xs">Alamat Lengkap</Label>
                    <Textarea value={vAlamat} onChange={(e) => setVAlamat(e.target.value)} rows={2} placeholder="Jalan, kota, provinsi, kode pos" />
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button onClick={handleSaveVendor} disabled={vSaving} className="gap-1.5">
                    {vSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                    {vEditId ? 'Simpan Perubahan' : 'Tambah Vendor'}
                  </Button>
                  {vEditId && (
                    <Button variant="outline" onClick={resetVendorForm}>Batal Ubah</Button>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader><TableRow>
                      <TableHead>Vendor</TableHead>
                      <TableHead>Alamat Lengkap</TableHead>
                      <TableHead>HP</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>PIC</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Aksi</TableHead>
                    </TableRow></TableHeader>
                    <TableBody>
                      {vendors.length === 0 ? (
                        <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-6">Belum ada vendor.</TableCell></TableRow>
                      ) : vendors.map((v) => (
                        <TableRow key={v.id}>
                          <TableCell className="font-medium">{v.namaVendor}</TableCell>
                          <TableCell className="max-w-[240px] truncate" title={v.alamatLengkap}>{v.alamatLengkap || '-'}</TableCell>
                          <TableCell>{v.nomorHp || '-'}</TableCell>
                          <TableCell>{v.email || '-'}</TableCell>
                          <TableCell>{v.penanggungJawab || '-'}</TableCell>
                          <TableCell>{v.aktif ? 'Aktif' : 'Nonaktif'}</TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setVEditId(v.id);
                                setVNama(v.namaVendor);
                                setVAlamat(v.alamatLengkap);
                                setVHp(v.nomorHp);
                                setVEmail(v.email);
                                setVPic(v.penanggungJawab);
                              }}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => handleDeleteVendor(v)}>
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* ============ GUDANG (Super Admin) ============ */}
        {tab === 'gudang' && (
          <div className="space-y-4">
            {isSuperAdmin ? (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">{gEditId ? 'Ubah Gudang Tujuan' : 'Tambah Gudang Tujuan'}</CardTitle>
                  <CardDescription>Lokasi gudang tujuan PO (mis. Vittoria). Hanya Super Admin yang dapat mengubah daftar ini.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Nama Gudang *</Label>
                      <Input value={gNama} onChange={(e) => setGNama(e.target.value)} placeholder="Cth: Vittoria" />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Kota</Label>
                      <Input value={gKota} onChange={(e) => setGKota(e.target.value)} placeholder="Kota" />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Alamat</Label>
                      <Input value={gAlamat} onChange={(e) => setGAlamat(e.target.value)} placeholder="Alamat gudang" />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button onClick={handleSaveGudang} disabled={gSaving} className="gap-1.5">
                      {gSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                      {gEditId ? 'Simpan Perubahan' : 'Tambah Gudang'}
                    </Button>
                    {gEditId && (
                      <Button variant="outline" onClick={resetGudangForm}>Batal Ubah</Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ) : (
              <p className="text-sm text-muted-foreground">
                Daftar gudang hanya dapat diubah Super Admin. Berikut lokasi yang tersedia untuk tujuan PO:
              </p>
            )}

            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>Nama Gudang</TableHead>
                    <TableHead>Kota</TableHead>
                    <TableHead>Alamat</TableHead>
                    <TableHead>Status</TableHead>
                    {isSuperAdmin && <TableHead className="text-right">Aksi</TableHead>}
                  </TableRow></TableHeader>
                  <TableBody>
                    {gudangs.length === 0 ? (
                      <TableRow><TableCell colSpan={isSuperAdmin ? 5 : 4} className="text-center text-muted-foreground py-6">Belum ada gudang.</TableCell></TableRow>
                    ) : gudangs.map((g) => (
                      <TableRow key={g.id}>
                        <TableCell className="font-medium">{g.namaGudang}</TableCell>
                        <TableCell>{g.kota || '-'}</TableCell>
                        <TableCell>{g.alamat || '-'}</TableCell>
                        <TableCell>{g.aktif ? 'Aktif' : 'Nonaktif'}</TableCell>
                        {isSuperAdmin && (
                          <TableCell className="text-right whitespace-nowrap">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setGEditId(g.id);
                                setGNama(g.namaGudang);
                                setGAlamat(g.alamat);
                                setGKota(g.kota);
                              }}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => handleDeleteGudang(g)}>
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        )}
      </div>

      {/* Detail PO Dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="sm:max-w-[760px] max-h-[90vh] overflow-y-auto print:hidden">
          <DialogHeader>
            <DialogTitle className="font-mono">{selectedPo?.poNumber}</DialogTitle>
            <DialogDescription>
              {selectedPo?.tanggalPo} • {selectedPo?.vendorNama} → {selectedPo?.gudangNama}
            </DialogDescription>
          </DialogHeader>
          {selectedPo && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg border bg-muted/40 p-3">
                  <p className="text-xs text-muted-foreground">Vendor</p>
                  <p className="font-semibold">{selectedPo.vendorNama}</p>
                  <p className="text-xs text-muted-foreground">{selectedPo.vendorAlamat}</p>
                  <p className="text-xs text-muted-foreground">{selectedPo.vendorHp} • {selectedPo.vendorEmail}</p>
                </div>
                <div className="rounded-lg border bg-muted/40 p-3 space-y-1">
                  <p className="text-xs text-muted-foreground">Proses & Email</p>
                  <p>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${STATUS_PILL[selectedPo.derivedStatus] || STATUS_PILL.DRAFT}`}>
                      {selectedPo.derivedStatus.replace(/_/g, ' ')}
                    </span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Email: {selectedPo.emailStatus}
                    {selectedPo.emailNote ? ` — ${selectedPo.emailNote}` : ''}
                  </p>
                  <p className="text-xs text-muted-foreground">Dibuat oleh: {selectedPo.dibuatOleh || '-'}</p>
                </div>
              </div>

              <Table>
                <TableHeader><TableRow>
                  <TableHead>Nama Barang</TableHead>
                  <TableHead className="text-right">Qty Pesan</TableHead>
                  <TableHead className="text-right">Harga</TableHead>
                  <TableHead className="text-right">Subtotal</TableHead>
                  <TableHead className="text-right">Diterima</TableHead>
                  <TableHead className="text-right">Selisih</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {selectedPo.items.map((it) => (
                    <TableRow key={`${it.skuName}-${it.satuan}`}>
                      <TableCell className="font-medium">{it.skuName} <span className="text-muted-foreground text-xs">({it.satuan})</span></TableCell>
                      <TableCell className="text-right">{it.qtyOrder.toLocaleString('id-ID')}</TableCell>
                      <TableCell className="text-right">{formatRp(it.hargaSatuan)}</TableCell>
                      <TableCell className="text-right">{formatRp(it.subtotal)}</TableCell>
                      <TableCell className="text-right">{it.qtyReceived.toLocaleString('id-ID')}</TableCell>
                      <TableCell className={`text-right font-bold ${it.selisih < 0 ? 'text-red-400' : it.selisih > 0 ? 'text-sky-400' : 'text-emerald-400'}`}>
                        {it.selisih > 0 ? `+${it.selisih.toLocaleString('id-ID')}` : it.selisih.toLocaleString('id-ID')}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="text-right font-bold">
                Total: {formatRp(selectedPo.totalNilai)} ({selectedPo.totalQty.toLocaleString('id-ID')} unit)
              </div>
              {selectedPo.catatan && (
                <p className="text-sm text-muted-foreground">Catatan: {selectedPo.catatan}</p>
              )}
            </div>
          )}
          <DialogFooter className="gap-2 flex-wrap">
            {selectedPo && (
              <>
                <Button variant="outline" onClick={() => downloadPoExcel(selectedPo)} className="gap-1.5">
                  <FileSpreadsheet className="h-4 w-4" /> Download Excel
                </Button>
                <Button variant="outline" onClick={() => handlePrintPo(selectedPo)} className="gap-1.5">
                  <Printer className="h-4 w-4" /> Cetak / Simpan PDF
                </Button>
              </>
            )}
            <Button onClick={() => setDetailOpen(false)}>Tutup</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Area cetak surat PO */}
      {selectedPo && (
        <div id="po-print-area" className="hidden print:block bg-white text-black p-8">
          <div style={{ borderBottom: '3px solid #222', paddingBottom: 12, marginBottom: 16 }}>
            <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>PURCHASE ORDER</h1>
            <p style={{ margin: '4px 0 0', fontSize: 13 }}>
              Nomor: <strong>{selectedPo.poNumber}</strong> • Tanggal: {selectedPo.tanggalPo}
            </p>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 16 }}>
            <div>
              <p style={{ margin: 0, fontWeight: 700 }}>Kepada Yth:</p>
              <p style={{ margin: '2px 0' }}>{selectedPo.vendorNama}</p>
              <p style={{ margin: 0 }}>{selectedPo.vendorAlamat}</p>
              <p style={{ margin: 0 }}>HP: {selectedPo.vendorHp} • Email: {selectedPo.vendorEmail}</p>
            </div>
            <div style={{ textAlign: 'right' }}>
              <p style={{ margin: 0, fontWeight: 700 }}>Gudang Tujuan:</p>
              <p style={{ margin: '2px 0' }}>{selectedPo.gudangNama}</p>
            </div>
          </div>
          <p style={{ fontSize: 13 }}>Mohon dipenuhi barang-barang berikut sesuai PO ini:</p>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr>
                <th style={{ border: '1px solid #444', padding: 6, textAlign: 'left' }}>No</th>
                <th style={{ border: '1px solid #444', padding: 6, textAlign: 'left' }}>Nama Barang</th>
                <th style={{ border: '1px solid #444', padding: 6, textAlign: 'right' }}>Qty</th>
                <th style={{ border: '1px solid #444', padding: 6, textAlign: 'left' }}>Satuan</th>
                <th style={{ border: '1px solid #444', padding: 6, textAlign: 'right' }}>Harga Satuan</th>
                <th style={{ border: '1px solid #444', padding: 6, textAlign: 'right' }}>Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {selectedPo.items.map((it, i) => (
                <tr key={i}>
                  <td style={{ border: '1px solid #444', padding: 6 }}>{i + 1}</td>
                  <td style={{ border: '1px solid #444', padding: 6 }}>{it.skuName}</td>
                  <td style={{ border: '1px solid #444', padding: 6, textAlign: 'right' }}>{it.qtyOrder.toLocaleString('id-ID')}</td>
                  <td style={{ border: '1px solid #444', padding: 6 }}>{it.satuan}</td>
                  <td style={{ border: '1px solid #444', padding: 6, textAlign: 'right' }}>{formatRp(it.hargaSatuan)}</td>
                  <td style={{ border: '1px solid #444', padding: 6, textAlign: 'right' }}>{formatRp(it.subtotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ textAlign: 'right', fontWeight: 700, fontSize: 14 }}>
            Total: {formatRp(selectedPo.totalNilai)} ({selectedPo.totalQty.toLocaleString('id-ID')} unit)
          </p>
          {selectedPo.catatan && <p style={{ fontSize: 13 }}>Catatan: {selectedPo.catatan}</p>}
          <div style={{ marginTop: 40, fontSize: 13, display: 'flex', justifyContent: 'space-between' }}>
            <div>
              <p style={{ margin: 0 }}>Dibuat oleh,</p>
              <p style={{ marginTop: 56, marginBottom: 0 }}>({selectedPo.dibuatOleh || 'Purchasing'})</p>
            </div>
            <div>
              <p style={{ margin: 0 }}>Dikonfirmasi Vendor,</p>
              <p style={{ marginTop: 56, marginBottom: 0 }}>( ______________________ )</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
