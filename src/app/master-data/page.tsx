'use client';

import { useState, useEffect, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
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
import { downloadFromEndpoint } from '@/lib/download';
import { downloadWorkbook } from '@/lib/download-xlsx';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  Database,
  RefreshCw,
  Search,
  Plus,
  Pencil,
  Trash2,
  Save,
  Download,
  Upload,
  Loader2,
  ShieldAlert,
  Package,
  Warehouse,
  Store,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatCurrencyInput, parseCurrencyInput } from '@/lib/currency-input';

interface CatalogItem {
  skuId: string;
  namaBarang: string;
  satuan: string;
  kategori: string;
  status: string;
  entitas: string;
  barcode: string;
  unitCost: number;
  leadTimeDays: number;
  safetyStockDays: number;
  activeFlag?: boolean;
}

interface RackItem {
  rackId: string;
  jenisLokasi: string;
  entitas: string;
  status: string;
  maxQty: number | null;
  currentQty: number;
  overLimit: boolean;
}

const ENT_FILTERS = [
  { value: 'ALL', label: 'Semua Entitas' },
  { value: 'BBB', label: 'BBB' },
  { value: 'BBT', label: 'BBT' },
] as const;

const ZONES = ['RACKING', 'FLOOR', 'CONTAINER', 'FREEZER'];

export default function MasterDataPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const role = (session?.user as any)?.role as string | undefined;
  const isSuperAdmin = role === 'super-admin';

  const [tab, setTab] = useState<'katalog' | 'rak' | 'outlet'>('katalog');

  // ---------- Outlet state ----------
  const [outletsList, setOutletsList] = useState<
    Array<{ id: string; namaOutlet: string; entitas: string; alamat: string; pic: string; nomorHp: string; aktif: boolean }>
  >([]);
  const [oLoading, setOLoading] = useState(false);
  const [oEditId, setOEditId] = useState<string | null>(null);
  const [oNama, setONama] = useState('');
  const [oEntitas, setOEntitas] = useState<'BBB' | 'BBT'>('BBB');
  const [oAlamat, setOAlamat] = useState('');
  const [oPic, setOPic] = useState('');
  const [oHp, setOHp] = useState('');
  const [oSaving, setOSaving] = useState(false);
  const [oMsg, setOMsg] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  async function loadOutlets(silent = false) {
    if (!silent) setOLoading(true);
    try {
      const res = await fetch('/api/order-outlet/outlets', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (!silent) setOMsg({ type: 'error', text: data?.error || 'Gagal memuat outlet' });
        return;
      }
      setOutletsList(Array.isArray(data) ? data : []);
    } catch {
      if (!silent) setOMsg({ type: 'error', text: 'Gagal memuat outlet' });
    } finally {
      if (!silent) setOLoading(false);
    }
  }

  useEffect(() => {
    if (tab === 'outlet') loadOutlets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  function resetOutletForm() {
    setOEditId(null);
    setONama('');
    setOAlamat('');
    setOPic('');
    setOHp('');
  }

  async function handleSaveOutlet() {
    if (!oNama.trim()) {
      setOMsg({ type: 'error', text: 'Nama outlet wajib diisi.' });
      return;
    }
    setOSaving(true);
    try {
      const res = await fetch('/api/order-outlet/outlets', {
        method: oEditId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: oEditId || undefined,
          namaOutlet: oNama.trim(),
          entitas: oEntitas,
          alamat: oAlamat.trim(),
          pic: oPic.trim(),
          nomorHp: oHp.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan outlet');
      setOMsg({ type: 'success', text: 'Outlet tersimpan.' });
      resetOutletForm();
      loadOutlets();
    } catch (e: any) {
      setOMsg({ type: 'error', text: e.message || 'Gagal menyimpan outlet' });
    } finally {
      setOSaving(false);
    }
  }

  async function handleDeleteOutlet(id: string, nama: string) {
    if (!window.confirm(`Hapus/nonaktifkan outlet ${nama}?`)) return;
    try {
      const res = await fetch(`/api/order-outlet/outlets?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus outlet');
      setOMsg({ type: 'success', text: data.message || 'Outlet dihapus.' });
      loadOutlets();
    } catch (e: any) {
      setOMsg({ type: 'error', text: e.message || 'Gagal menghapus outlet' });
    }
  }

  async function handleImportOutlets(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const XLSX = await import('xlsx');
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: '' });
      const pick = (row: any, keys: string[]) => {
        for (const k of Object.keys(row)) {
          const lk = k.toLowerCase();
          if (keys.some((kk) => lk.includes(kk))) return String(row[k] ?? '');
        }
        return '';
      };
      const mapped = rows
        .map((r: any) => ({
          namaOutlet: pick(r, ['nama outlet', 'nama', 'outlet']),
          entitas: pick(r, ['entitas']),
          alamat: pick(r, ['alamat']),
          pic: pick(r, ['pic', 'penanggung']),
          nomorHp: pick(r, ['hp', 'telepon', 'phone']),
        }))
        .filter((r) => r.namaOutlet);
      if (!mapped.length) {
        setOMsg({ type: 'error', text: 'Tidak ditemukan baris outlet yang valid (butuh kolom Nama Outlet & Entitas).' });
        return;
      }
      const res = await fetch('/api/order-outlet/outlets/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: mapped }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal mengimpor outlet');
      setOMsg({
        type: 'success',
        text: `Import selesai: ${data.created} baru, ${data.updated} diperbarui, ${data.skipped} dilewati.${Array.isArray(data.errors) && data.errors.length ? ' ' + data.errors.slice(0, 3).join(' ') : ''}`,
      });
      loadOutlets();
    } catch (err: any) {
      setOMsg({ type: 'error', text: err.message || 'Gagal mengimpor outlet' });
    } finally {
      e.target.value = '';
    }
  }

  async function downloadOutletTemplate() {
    try {
      const XLSX = await import('xlsx');
      const aoa = [
        ['Nama Outlet', 'Entitas', 'Alamat', 'PIC', 'Nomor HP'],
        ['Ciputat Cirendeu', 'BBT', 'Jl. Contoh No. 1, Tangerang Selatan', '', '08xxxxxxxxxx'],
        ['Cibadak', 'BBB', 'Jl. Contoh No. 2, Sukabumi', '', '08xxxxxxxxxx'],
      ];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Outlet');
      downloadWorkbook(wb, 'Template-Outlet.xlsx');
    } catch (e) {
      window.alert(e instanceof Error ? e.message : 'Gagal mengunduh template outlet');
    }
  }

  // ---------- Katalog state ----------
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [catLoading, setCatLoading] = useState(false);
  const [catError, setCatError] = useState<string | null>(null);
  const [catEntFilter, setCatEntFilter] = useState('ALL');
  const [catSearch, setCatSearch] = useState('');

  const [skuDialogOpen, setSkuDialogOpen] = useState(false);
  const [editingSkuId, setEditingSkuId] = useState<string | null>(null);
  const [fSkuId, setFSkuId] = useState('');
  const [fNama, setFNama] = useState('');
  const [fEntitas, setFEntitas] = useState<'BBB' | 'BBT'>('BBB');
  const [fSatuan, setFSatuan] = useState('Pcs');
  const [fKategori, setFKategori] = useState('General');
  const [fBarcode, setFBarcode] = useState('');
  const [fUnitCost, setFUnitCost] = useState('');
  const [fLead, setFLead] = useState('3');
  const [fSafety, setFSafety] = useState('3');
  const [fStatus, setFStatus] = useState('Active');
  const [fActive, setFActive] = useState(true);
  const [skuSaving, setSkuSaving] = useState(false);
  const [skuError, setSkuError] = useState<string | null>(null);

  const [deleteSkuTarget, setDeleteSkuTarget] = useState<CatalogItem | null>(null);
  const [deleteSkuLoading, setDeleteSkuLoading] = useState(false);
  const [deleteSkuError, setDeleteSkuError] = useState<string | null>(null);

  const [catImportOpen, setCatImportOpen] = useState(false);
  const [catImportFile, setCatImportFile] = useState<File | null>(null);
  const [catImportLoading, setCatImportLoading] = useState(false);
  const [catImportResult, setCatImportResult] = useState<{
    imported: number;
    created: number;
    updated: number;
    errors: Array<{ row: number; skuId: string; error: string }>;
  } | null>(null);
  const [catImportError, setCatImportError] = useState<string | null>(null);

  // ---------- Rak state ----------
  const [racks, setRacks] = useState<RackItem[]>([]);
  const [rackLoading, setRackLoading] = useState(false);
  const [rackError, setRackError] = useState<string | null>(null);
  const [rackEntFilter, setRackEntFilter] = useState('ALL');
  const [rackSearch, setRackSearch] = useState('');
  const [rackDrafts, setRackDrafts] = useState<Record<string, string>>({});
  const [entDrafts, setEntDrafts] = useState<Record<string, string>>({});
  const [rackSaving, setRackSaving] = useState<string | null>(null);
  const [rackExporting, setRackExporting] = useState(false);
  const [rackExportError, setRackExportError] = useState<string | null>(null);

  const [addRackOpen, setAddRackOpen] = useState(false);
  const [newRackId, setNewRackId] = useState('');
  const [newJenis, setNewJenis] = useState('RACKING');
  const [newEntitas, setNewEntitas] = useState<'BBB' | 'BBT'>('BBB');
  const [newStatus, setNewStatus] = useState('Active');
  const [newMaxQty, setNewMaxQty] = useState('');
  const [addRackLoading, setAddRackLoading] = useState(false);
  const [addRackError, setAddRackError] = useState<string | null>(null);

  const [deleteRackTarget, setDeleteRackTarget] = useState<RackItem | null>(null);
  const [deleteRackLoading, setDeleteRackLoading] = useState(false);
  const [deleteRackError, setDeleteRackError] = useState<string | null>(null);

  // ---------- Auth gate ----------
  useEffect(() => {
    if (status === 'unauthenticated') router.push('/login');
  }, [status, router]);

  // ---------- Fetchers ----------
  const fetchCatalog = useCallback(async (silent = false) => {
    if (!isSuperAdmin) return;
    if (!silent) {
      setCatLoading(true);
      setCatError(null);
    }
    try {
      const res = await fetch(`/api/catalog?ent=${catEntFilter}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Gagal memuat katalog');
      const json = await res.json();
      setCatalog(Array.isArray(json) ? json : []);
      if (silent) setCatError(null);
    } catch (e) {
      if (!silent) setCatError(e instanceof Error ? e.message : 'Gagal memuat katalog');
    } finally {
      if (!silent) setCatLoading(false);
    }
  }, [catEntFilter, isSuperAdmin]);

  const fetchRacks = useCallback(async (silent = false) => {
    if (!isSuperAdmin) return;
    if (!silent) {
      setRackLoading(true);
      setRackError(null);
    }
    try {
      const params = new URLSearchParams({ ent: rackEntFilter });
      if (rackSearch.trim()) params.set('search', rackSearch.trim());
      const res = await fetch(`/api/rack-settings?${params.toString()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Gagal memuat rak');
      const json = await res.json();
      const list: RackItem[] = json.racks || [];
      setRacks(list);
      setEntDrafts((prev) => {
        const next = { ...prev };
        for (const r of list) {
          if (next[r.rackId] === undefined) next[r.rackId] = r.entitas;
        }
        return next;
      });
      setRackDrafts((prev) => {
        const next = { ...prev };
        for (const r of list) {
          if (next[r.rackId] === undefined) next[r.rackId] = r.maxQty === null ? '' : String(r.maxQty);
        }
        return next;
      });
      if (silent) setRackError(null);
    } catch (e) {
      if (!silent) setRackError(e instanceof Error ? e.message : 'Gagal memuat rak');
    } finally {
      if (!silent) setRackLoading(false);
    }
  }, [rackEntFilter, rackSearch, isSuperAdmin]);

  useEffect(() => {
    if (isSuperAdmin) fetchCatalog();
  }, [isSuperAdmin, fetchCatalog]);

  useEffect(() => {
    if (isSuperAdmin && tab === 'rak') fetchRacks();
  }, [isSuperAdmin, tab, fetchRacks]);

  useRealtimeSync(async () => {
    if (!isSuperAdmin) return;
    if (tab === 'katalog') await fetchCatalog(true);
    else if (tab === 'rak') await fetchRacks(true);
    else if (tab === 'outlet') await loadOutlets(true);
  }, { intervalMs: 3000 });

  // ---------- Katalog handlers ----------
  const openAddSku = () => {
    setEditingSkuId(null);
    setFSkuId('');
    setFNama('');
    setFEntitas('BBB');
    setFSatuan('Pcs');
    setFKategori('General');
    setFBarcode('');
    setFUnitCost('');
    setFLead('3');
    setFSafety('3');
    setFStatus('Active');
    setFActive(true);
    setSkuError(null);
    setSkuDialogOpen(true);
  };

  const openEditSku = (item: CatalogItem) => {
    setEditingSkuId(item.skuId);
    setFSkuId(item.skuId);
    setFNama(item.namaBarang);
    setFEntitas(item.entitas === 'BBT' ? 'BBT' : 'BBB');
    setFSatuan(item.satuan);
    setFKategori(item.kategori);
    setFBarcode(item.barcode);
    setFUnitCost(formatCurrencyInput(item.unitCost || 0));
    setFLead(String(item.leadTimeDays ?? 3));
    setFSafety(String(item.safetyStockDays ?? 3));
    setFStatus(item.status || 'Active');
    setFActive(item.activeFlag ?? true);
    setSkuError(null);
    setSkuDialogOpen(true);
  };

  const handleSaveSku = async () => {
    setSkuSaving(true);
    setSkuError(null);
    const payload = {
      skuId: fSkuId.trim(),
      namaBarang: fNama.trim(),
      entitas: fEntitas,
      satuan: fSatuan.trim() || 'Pcs',
      kategori: fKategori.trim() || 'General',
      barcode: fBarcode.trim(),
      unitCost: parseCurrencyInput(fUnitCost) || 0,
      leadTimeDays: Number(fLead) || 3,
      safetyStockDays: Number(fSafety) || 3,
      status: fStatus,
      activeFlag: fActive,
    };
    try {
      const res = await fetch('/api/catalog', {
        method: editingSkuId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan SKU');
      setSkuDialogOpen(false);
      fetchCatalog();
    } catch (e) {
      setSkuError(e instanceof Error ? e.message : 'Gagal menyimpan SKU');
    } finally {
      setSkuSaving(false);
    }
  };

  const handleDeleteSku = async () => {
    if (!deleteSkuTarget) return;
    setDeleteSkuLoading(true);
    setDeleteSkuError(null);
    try {
      const res = await fetch(
        `/api/catalog?skuId=${encodeURIComponent(deleteSkuTarget.skuId)}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus SKU');
      setDeleteSkuTarget(null);
      fetchCatalog();
    } catch (e) {
      setDeleteSkuError(e instanceof Error ? e.message : 'Gagal menghapus SKU');
    } finally {
      setDeleteSkuLoading(false);
    }
  };

  const handleExportCatalog = async () => {
    try {
      const XLSX = await import('xlsx');
      const rows = [
        ['SKU ID', 'Nama Barang', 'Entitas', 'Satuan', 'Kategori', 'Barcode', 'Harga Satuan (Rp)', 'Lead Time (hari)', 'Safety Stock (hari)', 'Status'],
        ...filteredCatalog.map((c) => [
          c.skuId, c.namaBarang, c.entitas, c.satuan, c.kategori, c.barcode,
          Math.round(c.unitCost || 0), c.leadTimeDays, c.safetyStockDays, c.status,
        ]),
      ];
      const ws = XLSX.utils.aoa_to_sheet(rows);
      ws['!cols'] = [{ wch: 14 }, { wch: 36 }, { wch: 10 }, { wch: 10 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 18 }, { wch: 12 }];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Master SKU');
      downloadWorkbook(wb, `Master-SKU_${catEntFilter}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : 'Gagal mengekspor katalog');
    }
  };

  const handleExportRacks = async () => {
    if (rackExporting) return;
    setRackExporting(true);
    setRackExportError(null);
    try {
      await downloadFromEndpoint(
        `/api/rack-settings/export?ent=${encodeURIComponent(rackEntFilter)}`,
        `Rak_${rackEntFilter}_${new Date().toISOString().slice(0, 10)}.xlsx`
      );
    } catch (e) {
      setRackExportError(e instanceof Error ? e.message : 'Gagal mengunduh daftar rak');
    } finally {
      setRackExporting(false);
    }
  };

  const handleImportCatalog = async () => {
    if (!catImportFile) return;
    setCatImportLoading(true);
    setCatImportError(null);
    setCatImportResult(null);
    try {
      const fd = new FormData();
      fd.append('file', catImportFile);
      fd.append('entity', catEntFilter);
      const res = await fetch('/api/catalog/import', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengimpor katalog');
      setCatImportResult(data);
      fetchCatalog();
    } catch (e) {
      setCatImportError(e instanceof Error ? e.message : 'Gagal mengimpor katalog');
    } finally {
      setCatImportLoading(false);
    }
  };

  // ---------- Rak handlers ----------
  const handleSaveRackLimit = async (rack: RackItem) => {
    const raw = (rackDrafts[rack.rackId] ?? '').trim();
    const maxQty: number | null = raw === '' ? null : Number(raw);
    if (maxQty !== null && (!Number.isInteger(maxQty) || maxQty < 0)) return;
    setRackSaving(rack.rackId);
    try {
      const res = await fetch('/api/rack-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rackId: rack.rackId,
          maxQty,
          entitas: entDrafts[rack.rackId] ?? rack.entitas,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Gagal menyimpan batas qty');
      }
      setRacks((prev) =>
        prev.map((r) =>
          r.rackId === rack.rackId
            ? {
                ...r,
                maxQty,
                entitas: entDrafts[rack.rackId] ?? r.entitas,
                overLimit: maxQty !== null && r.currentQty > maxQty,
              }
            : r
        )
      );
    } catch {
      fetchRacks();
    } finally {
      setRackSaving(null);
    }
  };

  const handleAddRack = async () => {
    setAddRackLoading(true);
    setAddRackError(null);
    try {
      const res = await fetch('/api/rack-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rackId: newRackId.trim(),
          jenisLokasi: newJenis,
          entitas: newEntitas,
          status: newStatus,
          maxQty: newMaxQty.trim() === '' ? null : Number(newMaxQty),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menambah rak');
      setAddRackOpen(false);
      setNewRackId('');
      setNewMaxQty('');
      fetchRacks();
    } catch (e) {
      setAddRackError(e instanceof Error ? e.message : 'Gagal menambah rak');
    } finally {
      setAddRackLoading(false);
    }
  };

  const handleDeleteRack = async () => {
    if (!deleteRackTarget) return;
    setDeleteRackLoading(true);
    setDeleteRackError(null);
    try {
      const res = await fetch(
        `/api/rack-settings?rackId=${encodeURIComponent(deleteRackTarget.rackId)}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus rak');
      setDeleteRackTarget(null);
      fetchRacks();
    } catch (e) {
      setDeleteRackError(e instanceof Error ? e.message : 'Gagal menghapus rak');
    } finally {
      setDeleteRackLoading(false);
    }
  };

  // ---------- Derived ----------
  const filteredCatalog = catalog.filter((c) => {
    if (!catSearch) return true;
    const q = catSearch.toLowerCase();
    return (
      c.namaBarang.toLowerCase().includes(q) ||
      c.skuId.toLowerCase().includes(q) ||
      c.barcode.toLowerCase().includes(q)
    );
  });

  // ---------- Render gates ----------
  if (status === 'loading') {
    return (
      <div className="p-6 max-w-[1600px] mx-auto">
        <div className="flex justify-center items-center h-64">
          <RefreshCw className="h-8 w-8 animate-spin text-primary" />
        </div>
      </div>
    );
  }

  if (!isSuperAdmin) {
    return (
      <div className="p-6 max-w-[900px] mx-auto">
        <Card className="border-destructive/40">
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <ShieldAlert className="h-12 w-12 text-destructive" />
            <h1 className="text-xl font-bold">Akses Terbatas</h1>
            <p className="text-muted-foreground max-w-md">
              Menu Master Data hanya dapat diakses oleh <span className="font-semibold text-foreground">Super Admin</span>.
              Hubungi Super Admin untuk perubahan data master.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-5 max-w-[1600px] mx-auto">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Database className="h-6 w-6 text-primary" /> Master Data
        </h1>
      </div>

      {/* Tab switcher */}
      <div className="flex gap-2">
        <Button
          variant={tab === 'katalog' ? 'default' : 'outline'}
          onClick={() => setTab('katalog')}
          className="gap-2"
        >
          <Package className="h-4 w-4" /> Katalog SKU
        </Button>
        <Button
          variant={tab === 'rak' ? 'default' : 'outline'}
          onClick={() => setTab('rak')}
          className="gap-2"
        >
          <Warehouse className="h-4 w-4" /> Rak &amp; Lokasi
        </Button>
        <Button
          variant={tab === 'outlet' ? 'default' : 'outline'}
          onClick={() => setTab('outlet')}
          className="gap-2"
        >
          <Store className="h-4 w-4" /> Outlet
        </Button>
      </div>

      {tab === 'katalog' ? (
        <>
          {/* Katalog filters + actions */}
          <Card>
            <CardContent className="pt-5">
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-2">
                  <Label htmlFor="md-cat-ent">Entitas</Label>
                  <Select value={catEntFilter} onValueChange={setCatEntFilter}>
                    <SelectTrigger id="md-cat-ent" className="w-44">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ENT_FILTERS.map((o) => (
                        <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2 flex-1 min-w-[220px]">
                  <Label htmlFor="md-cat-search">Cari SKU / Nama / Barcode</Label>
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="md-cat-search"
                      placeholder="Ketik kata kunci..."
                      value={catSearch}
                      onChange={(e) => setCatSearch(e.target.value)}
                      className="pl-9"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={openAddSku} className="gap-2">
                    <Plus className="h-4 w-4" /> Tambah SKU
                  </Button>
                  <Button
                    variant="outline"
                    data-file-action
                    onClick={() => {
                      setCatImportOpen(true);
                      setCatImportFile(null);
                      setCatImportResult(null);
                      setCatImportError(null);
                    }}
                    className="gap-2"
                  >
                    <Upload className="h-4 w-4" /> Import Excel
                  </Button>
                  <Button data-file-action variant="outline" onClick={handleExportCatalog} className="gap-2">
                    <Download className="h-4 w-4" /> Download Excel
                  </Button>
                  <Button variant="outline" onClick={() => fetchCatalog()} className="gap-2">
                    <RefreshCw className={`h-4 w-4 ${catLoading ? 'animate-spin' : ''}`} /> Segarkan
                  </Button>
                </div>
              </div>
              <p className="text-xs text-muted-foreground mt-3">
                Menampilkan {filteredCatalog.length} SKU
              </p>
            </CardContent>
          </Card>

          {/* Katalog table */}
          <Card>
            <CardContent className="pt-4">
              {catError ? (
                <div className="p-4 rounded-lg border border-destructive/20 bg-destructive/10 text-destructive text-sm">
                  {catError}
                </div>
              ) : catLoading ? (
                <div className="flex justify-center py-14">
                  <RefreshCw className="h-7 w-7 animate-spin text-primary" />
                </div>
              ) : filteredCatalog.length === 0 ? (
                <p className="text-center py-12 text-muted-foreground">Tidak ada SKU yang cocok.</p>
              ) : (
                <div className="overflow-x-auto max-h-[560px] overflow-y-auto rounded-lg border border-border">
                  <Table>
                    <TableHeader className="sticky top-0 bg-popover/95 backdrop-blur-md z-10">
                      <TableRow>
                        <TableHead className="w-28">SKU ID</TableHead>
                        <TableHead>Nama Barang</TableHead>
                        <TableHead className="w-24 text-center">Entitas</TableHead>
                        <TableHead className="w-36">Kategori</TableHead>
                        <TableHead className="w-24 text-center">Satuan</TableHead>
                        <TableHead className="w-32 text-right">Harga Satuan</TableHead>
                        <TableHead className="w-24 text-center">Status</TableHead>
                        <TableHead className="w-32 text-right">Aksi</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredCatalog.map((item) => (
                        <TableRow key={item.skuId} className="odd:bg-muted/30 hover:bg-accent/60 transition-colors">
                          <TableCell className="font-mono text-xs">{item.skuId}</TableCell>
                          <TableCell className="text-sm font-medium">{item.namaBarang}</TableCell>
                          <TableCell className="text-center text-sm">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${item.entitas === 'BBB' ? 'bg-amber-100 text-amber-800 border-amber-200' : 'bg-sky-100 text-sky-800 border-sky-200'}`}>
                              {item.entitas}
                            </span>
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">{item.kategori}</TableCell>
                          <TableCell className="text-center text-sm">{item.satuan}</TableCell>
                          <TableCell className="text-right text-sm">
                            {Math.round(item.unitCost || 0).toLocaleString('id-ID')}
                          </TableCell>
                          <TableCell className="text-center text-sm">
                            <Badge variant={item.status === 'Active' ? 'secondary' : 'outline'}>{item.status}</Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1.5">
                              <Button size="sm" variant="outline" onClick={() => openEditSku(item)} className="gap-1.5">
                                <Pencil className="h-3.5 w-3.5" /> Edit
                              </Button>
                              <Button
                                size="sm"
                                variant="destructive"
                                onClick={() => {
                                  setDeleteSkuTarget(item);
                                  setDeleteSkuError(null);
                                }}
                                className="gap-1.5"
                              >
                                <Trash2 className="h-3.5 w-3.5" /> Hapus
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : tab === 'rak' ? (
        <>
          {/* Rak filters + actions */}
          <Card>
            <CardContent className="pt-5">
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-2">
                  <Label htmlFor="md-rack-ent">Entitas</Label>
                  <Select value={rackEntFilter} onValueChange={setRackEntFilter}>
                    <SelectTrigger id="md-rack-ent" className="w-44">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ENT_FILTERS.map((o) => (
                        <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2 flex-1 min-w-[220px]">
                  <Label htmlFor="md-rack-search">Cari Rak</Label>
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="md-rack-search"
                      placeholder="Ketik nomor rak..."
                      value={rackSearch}
                      onChange={(e) => setRackSearch(e.target.value)}
                      className="pl-9"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => { setAddRackOpen(true); setAddRackError(null); }} className="gap-2">
                    <Plus className="h-4 w-4" /> Tambah Rak
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    data-file-action
                    onClick={handleExportRacks}
                    disabled={rackExporting}
                    className="gap-2"
                  >
                    {rackExporting ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4" />
                    )}{' '}
                    {rackExporting ? 'Mengunduh...' : 'Download Excel'}
                  </Button>
                  <Button variant="outline" onClick={() => fetchRacks()} className="gap-2">
                    <RefreshCw className={`h-4 w-4 ${rackLoading ? 'animate-spin' : ''}`} /> Segarkan
                  </Button>
                </div>
              </div>
              <p className="text-xs text-muted-foreground mt-3">
                Menampilkan {racks.length} rak. Import rak massal tersedia di halaman Pengaturan Rak.
              </p>
              {rackExportError && (
                <div className="mt-2 flex items-center gap-2 p-3 rounded-lg border border-destructive/20 bg-destructive/10 text-destructive text-sm">
                  <Download className="h-4 w-4 flex-shrink-0" /> {rackExportError}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Rak table */}
          <Card>
            <CardContent className="pt-4">
              {rackError ? (
                <div className="p-4 rounded-lg border border-destructive/20 bg-destructive/10 text-destructive text-sm">
                  {rackError}
                </div>
              ) : rackLoading ? (
                <div className="flex justify-center py-14">
                  <RefreshCw className="h-7 w-7 animate-spin text-primary" />
                </div>
              ) : racks.length === 0 ? (
                <p className="text-center py-12 text-muted-foreground">Tidak ada rak yang cocok.</p>
              ) : (
                <div className="overflow-x-auto max-h-[560px] overflow-y-auto rounded-lg border border-border">
                  <Table>
                    <TableHeader className="sticky top-0 bg-popover/95 backdrop-blur-md z-10">
                      <TableRow>
                        <TableHead className="w-32">Nomor Rak</TableHead>
                        <TableHead className="w-32">Zona</TableHead>
                        <TableHead className="w-24 text-center">Entitas</TableHead>
                        <TableHead className="w-24 text-center">Status</TableHead>
                        <TableHead className="w-32 text-right">Stok Saat Ini</TableHead>
                        <TableHead className="w-48">Batas Qty</TableHead>
                        <TableHead className="w-44 text-right">Aksi</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {racks.map((rack) => (
                        <TableRow key={rack.rackId} className="odd:bg-muted/30 hover:bg-accent/60 transition-colors">
                          <TableCell className="font-mono text-sm font-medium">{rack.rackId}</TableCell>
                          <TableCell className="text-sm text-muted-foreground">{rack.jenisLokasi}</TableCell>
                          <TableCell>
                            <Select
                              value={entDrafts[rack.rackId] ?? rack.entitas}
                              onValueChange={(v) => setEntDrafts((p) => ({ ...p, [rack.rackId]: v }))}
                            >
                              <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="BBB">BBB</SelectItem>
                                <SelectItem value="BBT">BBT</SelectItem>
                              </SelectContent>
                            </Select>
                          </TableCell>
                          <TableCell className="text-center text-sm">
                            <Badge variant={rack.status === 'Active' ? 'secondary' : 'outline'}>{rack.status}</Badge>
                          </TableCell>
                          <TableCell className={`text-right text-sm font-semibold ${rack.overLimit ? 'text-destructive' : ''}`}>
                            {rack.currentQty.toLocaleString('id-ID')}
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              min={0}
                              step={1}
                              placeholder="∞ tanpa batas"
                              value={rackDrafts[rack.rackId] ?? ''}
                              onChange={(e) => setRackDrafts((p) => ({ ...p, [rack.rackId]: e.target.value }))}
                              className="w-36"
                              aria-label={`Batas qty rak ${rack.rackId}`}
                            />
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleSaveRackLimit(rack)}
                                disabled={rackSaving === rack.rackId}
                                className="gap-1.5"
                              >
                                {rackSaving === rack.rackId ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Save className="h-3.5 w-3.5" />
                                )}
                                Simpan
                              </Button>
                              <Button
                                size="sm"
                                variant="destructive"
                                onClick={() => {
                                  setDeleteRackTarget(rack);
                                  setDeleteRackError(null);
                                }}
                                className="gap-1.5"
                              >
                                <Trash2 className="h-3.5 w-3.5" /> Hapus
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : (
        <>
          {/* Outlet form + import */}
          <Card>
            <CardContent className="pt-5 space-y-3">
              <p className="font-semibold">{oEditId ? 'Ubah Outlet' : 'Tambah Outlet'}</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="md-o-nama">Nama Outlet *</Label>
                  <Input id="md-o-nama" value={oNama} onChange={(e) => setONama(e.target.value)} placeholder="Cth: Ciputat Cirendeu" disabled={oSaving} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="md-o-ent">Entitas</Label>
                  <Select value={oEntitas} onValueChange={(v) => setOEntitas(v as 'BBB' | 'BBT')} disabled={oSaving}>
                    <SelectTrigger id="md-o-ent"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="BBB">BBB</SelectItem>
                      <SelectItem value="BBT">BBT</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="md-o-pic">PIC</Label>
                  <Input id="md-o-pic" value={oPic} onChange={(e) => setOPic(e.target.value)} placeholder="Nama penanggung jawab" disabled={oSaving} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="md-o-hp">Nomor HP</Label>
                  <Input id="md-o-hp" value={oHp} onChange={(e) => setOHp(e.target.value)} placeholder="08xxxxxxxxxx" disabled={oSaving} />
                </div>
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="md-o-alamat">Alamat Lengkap</Label>
                  <Input id="md-o-alamat" value={oAlamat} onChange={(e) => setOAlamat(e.target.value)} placeholder="Jalan, kota, provinsi" disabled={oSaving} />
                </div>
              </div>
              <div className="flex gap-2 flex-wrap">
                <Button onClick={handleSaveOutlet} disabled={oSaving} className="gap-2">
                  <Save className="h-4 w-4" /> {oSaving ? 'Menyimpan...' : oEditId ? 'Simpan Perubahan' : 'Tambah Outlet'}
                </Button>
                {oEditId && (
                  <Button variant="outline" onClick={resetOutletForm} disabled={oSaving}>
                    Batal
                  </Button>
                )}
              </div>
              {oMsg && (
                <div className={`p-3 rounded-lg border text-sm ${oMsg.type === 'error' ? 'bg-destructive/10 border-destructive/20 text-destructive' : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600'}`}>
                  {oMsg.text}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5">
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-2 flex-1 min-w-[240px]">
                  <Label htmlFor="md-o-import">Import Outlet dari Excel</Label>
                  <Input id="md-o-import" type="file" accept=".xlsx,.xls" onChange={handleImportOutlets} />
                  <p className="text-xs text-muted-foreground">
                    Kolom: Nama Outlet, Entitas (BBB/BBT), Alamat, PIC, Nomor HP. Nama+entitas yang sama akan diperbarui.
                  </p>
                </div>
                <Button variant="outline" onClick={downloadOutletTemplate} className="gap-2">
                  <Download className="h-4 w-4" /> Download Template
                </Button>
                <Button variant="outline" onClick={() => loadOutlets()} disabled={oLoading} className="gap-2">
                  <RefreshCw className={`h-4 w-4 ${oLoading ? 'animate-spin' : ''}`} /> Segarkan
                </Button>
              </div>
              <p className="text-xs text-muted-foreground mt-3">
                Akun outlet dibuat di Manajemen Pengguna (role Outlet) lalu diikat ke outlet di sini.
              </p>
            </CardContent>
          </Card>

          {/* Outlets table */}
          <Card>
            <CardContent className="pt-4">
              {oLoading ? (
                <div className="flex justify-center py-14">
                  <RefreshCw className="h-7 w-7 animate-spin text-primary" />
                </div>
              ) : outletsList.length === 0 ? (
                <p className="text-center py-12 text-muted-foreground">Belum ada outlet.</p>
              ) : (
                <div className="overflow-x-auto max-h-[560px] overflow-y-auto rounded-lg border border-border">
                  <Table>
                    <TableHeader className="sticky top-0 bg-popover/95 backdrop-blur-md z-10">
                      <TableRow>
                        <TableHead>Nama Outlet</TableHead>
                        <TableHead className="w-24 text-center">Entitas</TableHead>
                        <TableHead>Alamat</TableHead>
                        <TableHead>PIC</TableHead>
                        <TableHead>Nomor HP</TableHead>
                        <TableHead className="w-24 text-center">Status</TableHead>
                        <TableHead className="w-28 text-right">Aksi</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {outletsList.map((o) => (
                        <TableRow key={o.id} className="odd:bg-muted/30 hover:bg-accent/60 transition-colors">
                          <TableCell className="text-sm font-medium">{o.namaOutlet}</TableCell>
                          <TableCell className="text-center text-sm">{o.entitas}</TableCell>
                          <TableCell className="text-sm text-muted-foreground max-w-[260px] truncate" title={o.alamat}>{o.alamat || '-'}</TableCell>
                          <TableCell className="text-sm">{o.pic || '-'}</TableCell>
                          <TableCell className="text-sm">{o.nomorHp || '-'}</TableCell>
                          <TableCell className="text-center text-sm">{o.aktif ? 'Aktif' : 'Nonaktif'}</TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setOEditId(o.id);
                                setONama(o.namaOutlet);
                                setOEntitas(o.entitas === 'BBT' ? 'BBT' : 'BBB');
                                setOAlamat(o.alamat);
                                setOPic(o.pic);
                                setOHp(o.nomorHp);
                              }}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => handleDeleteOutlet(o.id, o.namaOutlet)}>
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {/* SKU Add/Edit Dialog */}
      <Dialog open={skuDialogOpen} onOpenChange={setSkuDialogOpen}>
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>{editingSkuId ? 'Edit SKU' : 'Tambah SKU Baru'}</DialogTitle>
            <DialogDescription>
              {editingSkuId ? `Mengubah data master untuk SKU ${editingSkuId}.` : 'Isi data master SKU baru.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="sku-id">SKU ID <span className="text-destructive">*</span></Label>
                <Input id="sku-id" value={fSkuId} onChange={(e) => setFSkuId(e.target.value)} disabled={!!editingSkuId || skuSaving} placeholder="cth. BBB-001" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="sku-ent">Entitas</Label>
                <Select value={fEntitas} onValueChange={(v) => setFEntitas(v as 'BBB' | 'BBT')} disabled={skuSaving}>
                  <SelectTrigger id="sku-ent"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BBB">BBB</SelectItem>
                    <SelectItem value="BBT">BBT</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="sku-nama">Nama Barang <span className="text-destructive">*</span></Label>
              <Input id="sku-nama" value={fNama} onChange={(e) => setFNama(e.target.value)} disabled={skuSaving} />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-2">
                <Label htmlFor="sku-satuan">Satuan</Label>
                <Input id="sku-satuan" value={fSatuan} onChange={(e) => setFSatuan(e.target.value)} disabled={skuSaving} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="sku-kategori">Kategori</Label>
                <Input id="sku-kategori" value={fKategori} onChange={(e) => setFKategori(e.target.value)} disabled={skuSaving} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="sku-barcode">Barcode</Label>
                <Input id="sku-barcode" value={fBarcode} onChange={(e) => setFBarcode(e.target.value)} disabled={skuSaving} />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-2">
                <Label htmlFor="sku-cost">Harga Satuan (Rp)</Label>
                <Input
                  id="sku-cost"
                  type="text"
                  inputMode="decimal"
                  placeholder="Contoh: 50.000"
                  value={fUnitCost}
                  onChange={(e) => setFUnitCost(e.target.value)}
                  onBlur={(e) => setFUnitCost(formatCurrencyInput(parseCurrencyInput(e.target.value)))}
                  disabled={skuSaving}
                />
                <p className="text-[11px] text-muted-foreground">
                  {parseCurrencyInput(fUnitCost) < 0 ? 'Harga tidak boleh negatif' : formatCurrencyInput(parseCurrencyInput(fUnitCost))}
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="sku-lead">Lead Time (hari)</Label>
                <Input id="sku-lead" type="number" min={0} step="any" value={fLead} onChange={(e) => setFLead(e.target.value)} disabled={skuSaving} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="sku-safety">Safety Stock (hari)</Label>
                <Input id="sku-safety" type="number" min={0} step="any" value={fSafety} onChange={(e) => setFSafety(e.target.value)} disabled={skuSaving} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="sku-status">Status</Label>
                <Select value={fStatus} onValueChange={setFStatus} disabled={skuSaving}>
                  <SelectTrigger id="sku-status"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Active">Active</SelectItem>
                    <SelectItem value="Inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="sku-active">Tercantum Aktif</Label>
                <Select value={fActive ? 'aktif' : 'nonaktif'} onValueChange={(v) => setFActive(v === 'aktif')} disabled={skuSaving}>
                  <SelectTrigger id="sku-active"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="aktif">Aktif</SelectItem>
                    <SelectItem value="nonaktif">Nonaktif</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {skuError && (
              <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">{skuError}</div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSkuDialogOpen(false)} disabled={skuSaving}>Batal</Button>
            <Button type="button" onClick={handleSaveSku} disabled={skuSaving || !fSkuId.trim() || !fNama.trim()}>
              {skuSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              {skuSaving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete SKU Dialog */}
      <Dialog open={deleteSkuTarget !== null} onOpenChange={(o) => { if (!o) setDeleteSkuTarget(null); }}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="text-destructive">Hapus SKU {deleteSkuTarget?.skuId}?</DialogTitle>
            <DialogDescription>
              SKU <span className="font-semibold">{deleteSkuTarget?.namaBarang}</span> akan dihapus permanen dari katalog.
              Ledger historisnya tetap ada, tetapi SKU tidak lagi muncul di master.
            </DialogDescription>
          </DialogHeader>
          {deleteSkuError && (
            <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">{deleteSkuError}</div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteSkuTarget(null)} disabled={deleteSkuLoading}>Batal</Button>
            <Button type="button" variant="destructive" onClick={handleDeleteSku} disabled={deleteSkuLoading}>
              {deleteSkuLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
              {deleteSkuLoading ? 'Menghapus...' : 'Ya, Hapus SKU'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Catalog Import Dialog */}
      <Dialog open={catImportOpen} onOpenChange={setCatImportOpen}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Upload className="h-5 w-5" /> Import Master SKU (Excel)
            </DialogTitle>
            <DialogDescription>
              Format kolom: <span className="font-mono">SKU ID | Nama Barang | Entitas | Satuan | Kategori | Barcode | Harga Satuan (Rp) | Lead Time (hari) | Safety Stock (hari) | Status</span>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="cat-import-file">File Excel (.xlsx)</Label>
              <Input id="cat-import-file" type="file" accept=".xlsx,.xls" onChange={(e) => setCatImportFile(e.target.files?.[0] ?? null)} disabled={catImportLoading} />
            </div>
            {catImportError && (
              <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">{catImportError}</div>
            )}
            {catImportResult && (
              <div className="space-y-2">
                <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm rounded-lg">
                  Import selesai: {catImportResult.imported} baris (baru {catImportResult.created}, diperbarui {catImportResult.updated}).
                </div>
                {catImportResult.errors.length > 0 && (
                  <div className="max-h-40 overflow-y-auto space-y-1 text-sm text-destructive">
                    {catImportResult.errors.map((err, idx) => (
                      <p key={idx}>Baris {err.row} ({err.skuId}): {err.error}</p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCatImportOpen(false)} disabled={catImportLoading}>Tutup</Button>
            <Button type="button" onClick={handleImportCatalog} disabled={!catImportFile || catImportLoading}>
              {catImportLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
              {catImportLoading ? 'Mengimpor...' : 'Import'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Rack Dialog */}
      <Dialog open={addRackOpen} onOpenChange={setAddRackOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-5 w-5" /> Tambah Rak Baru
            </DialogTitle>
            <DialogDescription>Rak baru aktif dengan batas qty kosong (tanpa batas) sampai Anda mengaturnya.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="md-new-rack">Nomor Rak <span className="text-destructive">*</span></Label>
              <Input id="md-new-rack" placeholder="cth. A0101A" value={newRackId} onChange={(e) => setNewRackId(e.target.value)} disabled={addRackLoading} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="md-new-jenis">Jenis Lokasi</Label>
                <Select value={newJenis} onValueChange={setNewJenis} disabled={addRackLoading}>
                  <SelectTrigger id="md-new-jenis"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ZONES.map((z) => <SelectItem key={z} value={z}>{z}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="md-new-ent">Entitas</Label>
                <Select value={newEntitas} onValueChange={(v) => setNewEntitas(v as 'BBB' | 'BBT')} disabled={addRackLoading}>
                  <SelectTrigger id="md-new-ent"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BBB">BBB</SelectItem>
                    <SelectItem value="BBT">BBT</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="md-new-status">Status</Label>
                <Select value={newStatus} onValueChange={setNewStatus} disabled={addRackLoading}>
                  <SelectTrigger id="md-new-status"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Active">Active</SelectItem>
                    <SelectItem value="Nonaktif">Nonaktif</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="md-new-max">Batas Qty (opsional)</Label>
                <Input id="md-new-max" type="number" min={0} step={1} placeholder="Kosong = tanpa batas" value={newMaxQty} onChange={(e) => setNewMaxQty(e.target.value)} disabled={addRackLoading} />
              </div>
            </div>
            {addRackError && (
              <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">{addRackError}</div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAddRackOpen(false)} disabled={addRackLoading}>Batal</Button>
            <Button type="button" onClick={handleAddRack} disabled={!newRackId.trim() || addRackLoading}>
              {addRackLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
              {addRackLoading ? 'Menambah...' : 'Tambah Rak'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Rack Dialog */}
      <Dialog open={deleteRackTarget !== null} onOpenChange={(o) => { if (!o) setDeleteRackTarget(null); }}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Trash2 className="h-5 w-5" /> Hapus Rak {deleteRackTarget?.rackId}?
            </DialogTitle>
            <DialogDescription>Rak dengan stok bersih selain nol tidak dapat dihapus. Penghapusan rak permanen dan tidak dapat dibatalkan.</DialogDescription>
          </DialogHeader>
          {deleteRackTarget && (
            <div className="rounded-lg border bg-muted/50 p-3 text-sm space-y-1">
              <p><span className="text-muted-foreground">Zona / Entitas:</span> {deleteRackTarget.jenisLokasi} · {deleteRackTarget.entitas}</p>
              <p><span className="text-muted-foreground">Stok Saat Ini:</span> <span className="font-semibold">{deleteRackTarget.currentQty.toLocaleString('id-ID')} unit</span></p>
            </div>
          )}
          {deleteRackError && (
            <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">{deleteRackError}</div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteRackTarget(null)} disabled={deleteRackLoading}>Batal</Button>
            <Button type="button" variant="destructive" onClick={handleDeleteRack} disabled={deleteRackLoading}>
              {deleteRackLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
              {deleteRackLoading ? 'Menghapus...' : 'Ya, Hapus Rak'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
