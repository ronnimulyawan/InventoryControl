'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useSession } from 'next-auth/react';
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
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  Settings2,
  RefreshCw,
  Search,
  Save,
  AlertTriangle,
  Info,
  Infinity as InfinityIcon,
  Loader2,
  Plus,
  Download,
  Upload,
  Trash2,
} from 'lucide-react';

interface RackSetting {
  rackId: string;
  jenisLokasi: string;
  entitas: string;
  status: string;
  maxQty: number | null;
  currentQty: number;
  overLimit: boolean;
}

const ENTITY_OPTIONS = [
  { value: 'ALL', label: 'Semua Entitas' },
  { value: 'BBB', label: 'BBB' },
  { value: 'BBT', label: 'BBT' },
] as const;

export default function RackSettingsPage() {
  const { data: session } = useSession();
  const isSuperAdmin = (session?.user as any)?.role === 'super-admin';
  const [racks, setRacks] = useState<RackSetting[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [entDrafts, setEntDrafts] = useState<Record<string, string>>({});
  const [jenisDrafts, setJenisDrafts] = useState<Record<string, string>>({});
  const [statusDrafts, setStatusDrafts] = useState<Record<string, string>>({});
  const [pendingEntChange, setPendingEntChange] = useState<RackSetting | null>(null);
  const [savingRack, setSavingRack] = useState<string | null>(null);
  const [rowError, setRowError] = useState<Record<string, string>>({});
  const [rowSaved, setRowSaved] = useState<string | null>(null);

  // Pilih beberapa rak (checkbox) untuk dihapus massal.
  const [selectedRacks, setSelectedRacks] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleteLoading, setBulkDeleteLoading] = useState(false);
  const [bulkDeleteError, setBulkDeleteError] = useState<string | null>(null);
  const [bulkDeleteFailed, setBulkDeleteFailed] = useState<
    Array<{ rackId: string; reason: string }>
  >([]);

  // Add rack state
  const [addOpen, setAddOpen] = useState(false);
  const [newRackId, setNewRackId] = useState('');
  const [newJenis, setNewJenis] = useState('RACKING');
  const [newEntitas, setNewEntitas] = useState<'BBB' | 'BBT'>('BBB');
  const [newStatus, setNewStatus] = useState('Active');
  const [newMaxQty, setNewMaxQty] = useState('');
  const [addLoading, setAddLoading] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Delete rack state
  const [deleteTarget, setDeleteTarget] = useState<RackSetting | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Import racks state
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importResult, setImportResult] = useState<{
    created: number;
    updated: number;
    errors: Array<{ row: number; rackId: string; reason: string }>;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ ent: entityFilter });
      if (search.trim()) params.set('search', search.trim());
      const res = await fetch(`/api/rack-settings?${params.toString()}`);
      if (!res.ok) throw new Error('Gagal memuat pengaturan rak');
      const json = await res.json();
      const list: RackSetting[] = json.racks || [];
      setRacks(list);
      setSelectedRacks((prev) => {
        if (prev.size === 0) return prev;
        const available = new Set(list.map((r) => r.rackId));
        return new Set([...prev].filter((id) => available.has(id)));
      });
      setDrafts((prev) => {
        const next: Record<string, string> = { ...prev };
        for (const r of list) {
          if (next[r.rackId] === undefined) {
            next[r.rackId] = r.maxQty === null ? '' : String(r.maxQty);
          }
        }
        return next;
      });
      setEntDrafts((prev) => {
        const next: Record<string, string> = { ...prev };
        for (const r of list) if (next[r.rackId] === undefined) next[r.rackId] = r.entitas;
        return next;
      });
      setJenisDrafts((prev) => {
        const next: Record<string, string> = { ...prev };
        for (const r of list) if (next[r.rackId] === undefined) next[r.rackId] = r.jenisLokasi;
        return next;
      });
      setStatusDrafts((prev) => {
        const next: Record<string, string> = { ...prev };
        for (const r of list) if (next[r.rackId] === undefined) next[r.rackId] = r.status;
        return next;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat pengaturan rak');
    } finally {
      setLoading(false);
    }
  }, [entityFilter, search]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const saveRack = (rack: RackSetting) => {
    const newEnt = entDrafts[rack.rackId] ?? rack.entitas;
    if (newEnt !== rack.entitas) {
      setPendingEntChange(rack);
      return;
    }
    void doSaveRack(rack);
  };

  const doSaveRack = async (rack: RackSetting) => {
    const raw = (drafts[rack.rackId] ?? '').trim();
    const maxQty: number | null = raw === '' ? null : Number(raw);
    if (
      maxQty !== null &&
      (!Number.isInteger(maxQty) || maxQty < 0)
    ) {
      setRowError((p) => ({ ...p, [rack.rackId]: 'Batas qty harus bilangan bulat ≥ 0' }));
      return;
    }
    const entitas = entDrafts[rack.rackId] ?? rack.entitas;
    const jenisLokasi = jenisDrafts[rack.rackId] ?? rack.jenisLokasi;
    const statusVal = statusDrafts[rack.rackId] ?? rack.status;
    setSavingRack(rack.rackId);
    setRowError((p) => ({ ...p, [rack.rackId]: '' }));
    setRowSaved(null);
    try {
      const res = await fetch('/api/rack-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rackId: rack.rackId, maxQty, entitas, jenisLokasi, status: statusVal }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menyimpan data rak');
      setRacks((prev) =>
        prev.map((r) =>
          r.rackId === rack.rackId
            ? {
                ...r,
                maxQty,
                entitas,
                jenisLokasi,
                status: statusVal,
                overLimit: maxQty !== null && r.currentQty > maxQty,
              }
            : r
        )
      );
      setRowSaved(rack.rackId);
      window.setTimeout(() => setRowSaved((c) => (c === rack.rackId ? null : c)), 3000);
    } catch (e) {
      setRowError((p) => ({
        ...p,
        [rack.rackId]: e instanceof Error ? e.message : 'Gagal menyimpan data rak',
      }));
    } finally {
      setSavingRack(null);
    }
  };

  const handleAddRack = async () => {
    setAddLoading(true);
    setAddError(null);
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
      setAddOpen(false);
      setNewRackId('');
      setNewMaxQty('');
      fetchData();
    } catch (e) {
      setAddError(e instanceof Error ? e.message : 'Gagal menambah rak');
    } finally {
      setAddLoading(false);
    }
  };

  const toggleRackSelection = (rackId: string, checked: boolean) => {
    setSelectedRacks((prev) => {
      const next = new Set(prev);
      if (checked) next.add(rackId);
      else next.delete(rackId);
      return next;
    });
  };

  const handleDeleteRack = async () => {
    if (!deleteTarget) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      const res = await fetch(
        `/api/rack-settings?rackId=${encodeURIComponent(deleteTarget.rackId)}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus rak');
      setDeleteTarget(null);
      fetchData();
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : 'Gagal menghapus rak');
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleExportRacks = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      // Unduh lewat fetch + blob agar tidak diblokir pemblokir popup / WebView
      // dan cookie sesi login tetap terkirim.
      const res = await fetch(`/api/rack-settings/export?ent=${encodeURIComponent(entityFilter)}`);
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || 'Gagal mengunduh daftar rak');
      }
      const blob = await res.blob();
      const disp = res.headers.get('Content-Disposition') || '';
      const match = /filename="?([^";]+)"?/i.exec(disp);
      const filename =
        match?.[1] || `Rak_${entityFilter}_${new Date().toISOString().slice(0, 10)}.xlsx`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'Gagal mengunduh daftar rak');
    } finally {
      setExporting(false);
    }
  };

  const handleImportRacks = async () => {
    if (!importFile) return;
    setImportLoading(true);
    setImportError(null);
    setImportResult(null);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      const res = await fetch('/api/rack-settings/import', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengimpor rak');
      setImportResult(data);
      fetchData();
    } catch (e) {
      setImportError(e instanceof Error ? e.message : 'Gagal mengimpor rak');
    } finally {
      setImportLoading(false);
    }
  };

  // Urutkan A-Z berdasarkan nomor rak (natural: A0102 sebelum A01010).
  const sortedRacks = useMemo(
    () =>
      [...racks].sort((a, b) =>
        a.rackId.localeCompare(b.rackId, 'id', { numeric: true, sensitivity: 'base' })
      ),
    [racks]
  );

  const allVisibleSelected =
    sortedRacks.length > 0 && sortedRacks.every((r) => selectedRacks.has(r.rackId));

  const toggleSelectAllVisible = () => {
    setSelectedRacks((prev) => {
      if (allVisibleSelected) {
        const next = new Set(prev);
        for (const r of sortedRacks) next.delete(r.rackId);
        return next;
      }
      const next = new Set(prev);
      for (const r of sortedRacks) next.add(r.rackId);
      return next;
    });
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedRacks);
    if (ids.length === 0) return;
    setBulkDeleteLoading(true);
    setBulkDeleteError(null);
    setBulkDeleteFailed([]);
    try {
      const res = await fetch(
        `/api/rack-settings?rackIds=${encodeURIComponent(ids.join(','))}`,
        { method: 'DELETE' }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || 'Gagal menghapus rak yang dipilih');
      }
      const deleted: string[] = Array.isArray(data?.deleted) ? data.deleted : [];
      const failed: Array<{ rackId: string; reason: string }> = Array.isArray(data?.failed)
        ? data.failed
        : [];
      if (deleted.length > 0) {
        const deletedSet = new Set(deleted);
        setRacks((prev) => prev.filter((r) => !deletedSet.has(r.rackId)));
      }
      setSelectedRacks(new Set(failed.map((f) => f.rackId)));
      if (failed.length > 0) {
        setBulkDeleteFailed(failed);
        setBulkDeleteError(
          `${deleted.length} rak terhapus, ${failed.length} rak gagal dihapus:`
        );
      } else {
        setBulkDeleteOpen(false);
      }
    } catch (e) {
      setBulkDeleteError(e instanceof Error ? e.message : 'Gagal menghapus rak yang dipilih');
    } finally {
      setBulkDeleteLoading(false);
    }
  };

  const limitedCount = racks.filter((r) => r.maxQty !== null).length;
  const overLimitCount = racks.filter((r) => r.overLimit).length;

  return (
    <div className="p-6 space-y-5 max-w-[1600px] mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Settings2 className="h-6 w-6 text-primary" /> Pengaturan Rak
          </h1>
        </div>
        <div className="flex flex-wrap gap-2 self-start lg:self-auto">
          {isSuperAdmin && (
          <Button
            onClick={() => {
              setAddOpen(true);
              setAddError(null);
            }}
            className="items-center justify-center gap-2"
          >
            <Plus className="h-4 w-4" /> Tambah Rak
          </Button>
          )}
          {isSuperAdmin && (
          <Button
            variant="outline"
            data-file-action
            onClick={() => {
              setImportOpen(true);
              setImportFile(null);
              setImportResult(null);
              setImportError(null);
            }}
            className="items-center justify-center gap-2"
          >
            <Upload className="h-4 w-4" /> Import Excel
          </Button>
          )}
          <Button
            type="button"
            variant="outline"
            data-file-action
            onClick={handleExportRacks}
            disabled={exporting}
            className="items-center justify-center gap-2"
          >
            {exporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}{' '}
            {exporting ? 'Mengunduh...' : 'Download Excel'}
          </Button>
          <Button variant="outline" onClick={fetchData} className="items-center justify-center gap-2">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Segarkan
          </Button>
        </div>
      </div>

      {exportError && (
        <div className="flex items-center gap-2 p-3 rounded-lg border border-destructive/20 bg-destructive/10 text-destructive text-sm">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" /> {exportError}
        </div>
      )}

      {/* Filters */}
      <Card>
        <CardContent className="pt-5">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="space-y-2">
              <Label htmlFor="rs-entity">Entitas</Label>
              <Select value={entityFilter} onValueChange={setEntityFilter}>
                <SelectTrigger id="rs-entity">
                  <SelectValue placeholder="Pilih entitas" />
                </SelectTrigger>
                <SelectContent>
                  {ENTITY_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="rs-search">Cari Rak</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  id="rs-search"
                  placeholder="Ketik nomor rak, mis. A0101..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9"
                />
              </div>
            </div>
          </div>
          <p className="text-xs text-muted-foreground mt-3">
            Menampilkan {racks.length} rak — {limitedCount} dengan batas,{' '}
            {racks.length - limitedCount} tanpa batas (∞)
            {overLimitCount > 0 && (
              <span className="text-destructive font-medium">
                {' '}· {overLimitCount} rak melebihi batas saat ini
              </span>
            )}
          </p>
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <CardTitle className="text-base">Daftar Rak &amp; Batas Qty</CardTitle>
            {isSuperAdmin && selectedRacks.size > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs text-muted-foreground">
                  {selectedRacks.size} rak dipilih
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedRacks(new Set())}
                >
                  Batal pilih
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  className="gap-1.5"
                  onClick={() => {
                    setBulkDeleteError(null);
                    setBulkDeleteFailed([]);
                    setBulkDeleteOpen(true);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Hapus Terpilih ({selectedRacks.size})
                </Button>
              </div>
            )}
          </div>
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
          ) : racks.length === 0 ? (
            <div className="text-center py-14 text-muted-foreground">
              <Info className="h-10 w-10 mx-auto mb-3 opacity-50" />
              <p>Tidak ada rak yang cocok dengan filter.</p>
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[560px] overflow-y-auto rounded-lg border border-border">
              <Table>
                <TableHeader className="sticky top-0 bg-popover/95 backdrop-blur-md z-10">
                  <TableRow>
                    {isSuperAdmin && (
                      <TableHead className="w-10 text-center">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-primary cursor-pointer"
                          checked={allVisibleSelected}
                          onChange={toggleSelectAllVisible}
                          aria-label="Pilih semua rak"
                          title="Pilih semua rak"
                        />
                      </TableHead>
                    )}
                    <TableHead className="w-36">Nomor Rak</TableHead>
                    <TableHead className="w-32">Zona</TableHead>
                    <TableHead className="w-24 text-center">Entitas</TableHead>
                    <TableHead className="w-24 text-center">Status</TableHead>
                    <TableHead className="w-32 text-right">Stok Saat Ini</TableHead>
                    <TableHead className="w-48">Batas Qty (kosong = ∞)</TableHead>
                    <TableHead className="w-32 text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedRacks.map((rack) => (
                    <TableRow
                      key={rack.rackId}
                      className={`odd:bg-muted/30 hover:bg-accent/60 transition-colors ${
                        selectedRacks.has(rack.rackId) ? 'bg-primary/10' : ''
                      }`}
                    >
                      {isSuperAdmin && (
                        <TableCell className="text-center">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-primary cursor-pointer"
                            checked={selectedRacks.has(rack.rackId)}
                            onChange={(e) => toggleRackSelection(rack.rackId, e.target.checked)}
                            aria-label={`Pilih rak ${rack.rackId}`}
                          />
                        </TableCell>
                      )}
                      <TableCell className="font-mono text-sm font-medium">
                        {rack.rackId}
                      </TableCell>
                      <TableCell>
                        <Select
                          value={jenisDrafts[rack.rackId] ?? rack.jenisLokasi}
                          onValueChange={(v) => setJenisDrafts((p) => ({ ...p, [rack.rackId]: v }))}
                          disabled={!isSuperAdmin}
                        >
                          <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="RACKING">RACKING</SelectItem>
                            <SelectItem value="FLOOR">FLOOR</SelectItem>
                            <SelectItem value="CONTAINER">CONTAINER</SelectItem>
                            <SelectItem value="FREEZER">FREEZER</SelectItem>
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell>
                        <Select
                          value={entDrafts[rack.rackId] ?? rack.entitas}
                          onValueChange={(v) => setEntDrafts((p) => ({ ...p, [rack.rackId]: v }))}
                          disabled={!isSuperAdmin}
                        >
                          <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="BBB">BBB</SelectItem>
                            <SelectItem value="BBT">BBT</SelectItem>
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell>
                        <Select
                          value={statusDrafts[rack.rackId] ?? rack.status}
                          onValueChange={(v) => setStatusDrafts((p) => ({ ...p, [rack.rackId]: v }))}
                          disabled={!isSuperAdmin}
                        >
                          <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Active">Active</SelectItem>
                            <SelectItem value="Nonaktif">Nonaktif</SelectItem>
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell
                        className={`text-right text-sm font-semibold ${
                          rack.overLimit ? 'text-destructive' : ''
                        }`}
                      >
                        {rack.currentQty.toLocaleString('id-ID')}
                        {rack.overLimit && (
                          <span className="ml-1.5 text-[10px] font-bold text-destructive">
                            MELEBIH!
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Input
                            type="number"
                            min={0}
                            step={1}
                            placeholder="∞ tanpa batas"
                            value={drafts[rack.rackId] ?? ''}
                            onChange={(e) =>
                              setDrafts((p) => ({ ...p, [rack.rackId]: e.target.value }))
                            }
                            className="w-36"
                            disabled={!isSuperAdmin}
                            aria-label={`Batas qty rak ${rack.rackId}`}
                          />
                          {(drafts[rack.rackId] ?? '') === '' && rack.maxQty === null && (
                            <InfinityIcon className="h-4 w-4 text-muted-foreground" />
                          )}
                        </div>
                        {rowError[rack.rackId] && (
                          <p className="text-xs text-destructive mt-1">{rowError[rack.rackId]}</p>
                        )}
                        {rowSaved === rack.rackId && (
                          <p className="text-xs text-emerald-600 mt-1">Tersimpan ✓</p>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {isSuperAdmin ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => saveRack(rack)}
                            disabled={savingRack === rack.rackId}
                            className="gap-1.5"
                          >
                            {savingRack === rack.rackId ? (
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
                              setDeleteTarget(rack);
                              setDeleteError(null);
                            }}
                            disabled={savingRack === rack.rackId}
                            className="gap-1.5"
                            title={`Hapus rak ${rack.rackId}`}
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

      {/* Bulk Delete Racks Dialog */}
      <Dialog
        open={bulkDeleteOpen}
        onOpenChange={(open) => {
          if (!bulkDeleteLoading) {
            setBulkDeleteOpen(open);
            if (!open) {
              setBulkDeleteError(null);
              setBulkDeleteFailed([]);
            }
          }
        }}
      >
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Trash2 className="h-5 w-5" /> Hapus {selectedRacks.size} Rak Terpilih?
            </DialogTitle>
            <DialogDescription>
              Rak yang masih memiliki stok bersih selain nol tidak dapat dihapus dan akan
              dilaporkan di bawah. Penghapusan bersifat permanen.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-48 overflow-y-auto rounded-lg border bg-muted/40 p-3 text-sm">
            <div className="flex flex-wrap gap-1.5">
              {Array.from(selectedRacks).sort().map((id) => (
                <span key={id} className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-xs">
                  {id}
                </span>
              ))}
            </div>
          </div>
          {bulkDeleteError && (
            <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg space-y-1">
              <p className="font-medium">{bulkDeleteError}</p>
              {bulkDeleteFailed.map((f) => (
                <p key={f.rackId} className="text-xs">
                  <span className="font-mono font-semibold">{f.rackId}</span>: {f.reason}
                </p>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setBulkDeleteOpen(false)}
              disabled={bulkDeleteLoading}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleBulkDelete}
              disabled={bulkDeleteLoading || selectedRacks.size === 0}
            >
              {bulkDeleteLoading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-2 h-4 w-4" />
              )}
              {bulkDeleteLoading ? 'Menghapus...' : `Ya, Hapus ${selectedRacks.size} Rak`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Rack Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-5 w-5" /> Tambah Rak Baru
            </DialogTitle>
            <DialogDescription>
              Rak baru aktif dengan batas qty kosong (tanpa batas) sampai Anda mengaturnya.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="new-rack-id">Nomor Rak <span className="text-destructive">*</span></Label>
              <Input
                id="new-rack-id"
                placeholder="cth. A0101A"
                value={newRackId}
                onChange={(e) => setNewRackId(e.target.value)}
                disabled={addLoading}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="new-jenis">Jenis Lokasi</Label>
                <Select value={newJenis} onValueChange={setNewJenis} disabled={addLoading}>
                  <SelectTrigger id="new-jenis">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="RACKING">RACKING</SelectItem>
                    <SelectItem value="FLOOR">FLOOR</SelectItem>
                    <SelectItem value="CONTAINER">CONTAINER</SelectItem>
                    <SelectItem value="FREEZER">FREEZER</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-entitas">Entitas</Label>
                <Select
                  value={newEntitas}
                  onValueChange={(v) => setNewEntitas(v as 'BBB' | 'BBT')}
                  disabled={addLoading}
                >
                  <SelectTrigger id="new-entitas">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BBB">BBB</SelectItem>
                    <SelectItem value="BBT">BBT</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="new-status">Status</Label>
                <Select value={newStatus} onValueChange={setNewStatus} disabled={addLoading}>
                  <SelectTrigger id="new-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Active">Active</SelectItem>
                    <SelectItem value="Nonaktif">Nonaktif</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-maxqty">Batas Qty (opsional)</Label>
                <Input
                  id="new-maxqty"
                  type="number"
                  min={0}
                  step={1}
                  placeholder="Kosong = tanpa batas"
                  value={newMaxQty}
                  onChange={(e) => setNewMaxQty(e.target.value)}
                  disabled={addLoading}
                />
              </div>
            </div>
            {addError && (
              <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">
                {addError}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)} disabled={addLoading}>
              Batal
            </Button>
            <Button type="button" onClick={handleAddRack} disabled={!newRackId.trim() || addLoading}>
              {addLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
              {addLoading ? 'Menambah...' : 'Tambah Rak'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Rack Dialog */}
      <Dialog open={deleteTarget !== null} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Trash2 className="h-5 w-5" /> Hapus Rak {deleteTarget?.rackId}?
            </DialogTitle>
            <DialogDescription>
              Rak dengan stok bersih selain nol tidak dapat dihapus. Penghapusan rak
              permanen dan tidak dapat dibatalkan.
            </DialogDescription>
          </DialogHeader>
          {deleteTarget && (
            <div className="rounded-lg border bg-muted/50 p-3 text-sm space-y-1">
              <p><span className="text-muted-foreground">Nomor Rak:</span> <span className="font-mono font-semibold">{deleteTarget.rackId}</span></p>
              <p><span className="text-muted-foreground">Zona / Entitas:</span> {deleteTarget.jenisLokasi} · {deleteTarget.entitas}</p>
              <p><span className="text-muted-foreground">Stok Saat Ini:</span> <span className="font-semibold">{deleteTarget.currentQty.toLocaleString('id-ID')} unit</span></p>
            </div>
          )}
          {deleteError && (
            <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">
              {deleteError}
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleteLoading}>
              Batal
            </Button>
            <Button type="button" variant="destructive" onClick={handleDeleteRack} disabled={deleteLoading}>
              {deleteLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
              {deleteLoading ? 'Menghapus...' : 'Ya, Hapus Rak'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Import Racks Dialog */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Upload className="h-5 w-5" /> Import Rak dari Excel
            </DialogTitle>
            <DialogDescription>
              Unggah Excel daftar rak (mis. hasil Download yang telah diedit).
              Format kolom: <span className="font-mono">Nomor Rak | Jenis Lokasi | Entitas | Status | Batas Qty</span>.
              Rak yang sudah ada akan diperbarui.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="rack-import-file">File Excel (.xlsx)</Label>
              <Input
                id="rack-import-file"
                type="file"
                accept=".xlsx,.xls"
                onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
                disabled={importLoading}
              />
              <p className="text-xs text-muted-foreground">
                Baris pertama harus header. “Nomor Rak” wajib; kolom lain boleh kosong (default RACKING/Active/tanpa batas).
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
                  Import selesai: {importResult.created} rak baru dibuat, {importResult.updated} rak diperbarui.
                </div>
                {importResult.errors.length > 0 && (
                  <div className="max-h-40 overflow-y-auto space-y-1 text-sm text-destructive">
                    {importResult.errors.map((err, idx) => (
                      <p key={idx}>Baris {err.row} ({err.rackId}): {err.reason}</p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setImportOpen(false)} disabled={importLoading}>
              Tutup
            </Button>
            <Button type="button" onClick={handleImportRacks} disabled={!importFile || importLoading}>
              {importLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
              {importLoading ? 'Mengimpor...' : 'Import'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm entity change */}
      <Dialog open={pendingEntChange !== null} onOpenChange={(o) => { if (!o) setPendingEntChange(null); }}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-600">
              <AlertTriangle className="h-5 w-5" /> Ubah Entitas Rak {pendingEntChange?.rackId}?
            </DialogTitle>
            <DialogDescription>
              Entitas rak akan berubah dari{' '}
              <b>{pendingEntChange?.entitas}</b> ke{' '}
              <b>{pendingEntChange ? (entDrafts[pendingEntChange.rackId] ?? pendingEntChange.entitas) : ''}</b>.
              Stok yang ada di rak ini akan terbaca di bawah entitas baru pada tampilan stok.
              Pastikan perubahan ini memang dimaksudkan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPendingEntChange(null)}>Batal</Button>
            <Button
              type="button"
              onClick={() => {
                const rack = pendingEntChange;
                setPendingEntChange(null);
                if (rack) void doSaveRack(rack);
              }}
            >
              Ya, Ubah Entitas &amp; Simpan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
