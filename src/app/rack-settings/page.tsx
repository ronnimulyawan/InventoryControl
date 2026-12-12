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
import { Badge } from '@/components/ui/badge';
import {
  Settings2,
  RefreshCw,
  Search,
  Save,
  AlertTriangle,
  Info,
  Infinity as InfinityIcon,
  Loader2,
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
  const [racks, setRacks] = useState<RackSetting[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingRack, setSavingRack] = useState<string | null>(null);
  const [rowError, setRowError] = useState<Record<string, string>>({});
  const [rowSaved, setRowSaved] = useState<string | null>(null);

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
      setDrafts((prev) => {
        const next: Record<string, string> = { ...prev };
        for (const r of list) {
          if (next[r.rackId] === undefined) {
            next[r.rackId] = r.maxQty === null ? '' : String(r.maxQty);
          }
        }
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

  const saveRack = async (rack: RackSetting) => {
    const raw = (drafts[rack.rackId] ?? '').trim();
    const maxQty: number | null = raw === '' ? null : Number(raw);
    if (
      maxQty !== null &&
      (!Number.isInteger(maxQty) || maxQty < 0)
    ) {
      setRowError((p) => ({ ...p, [rack.rackId]: 'Batas qty harus bilangan bulat ≥ 0' }));
      return;
    }
    setSavingRack(rack.rackId);
    setRowError((p) => ({ ...p, [rack.rackId]: '' }));
    setRowSaved(null);
    try {
      const res = await fetch('/api/rack-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rackId: rack.rackId, maxQty }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menyimpan batas qty');
      setRacks((prev) =>
        prev.map((r) =>
          r.rackId === rack.rackId
            ? { ...r, maxQty, overLimit: maxQty !== null && r.currentQty > maxQty }
            : r
        )
      );
      setRowSaved(rack.rackId);
      window.setTimeout(() => setRowSaved((c) => (c === rack.rackId ? null : c)), 3000);
    } catch (e) {
      setRowError((p) => ({
        ...p,
        [rack.rackId]: e instanceof Error ? e.message : 'Gagal menyimpan batas qty',
      }));
    } finally {
      setSavingRack(null);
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
          <p className="text-muted-foreground mt-1">
            Atur batas qty maksimum per rak. Kosongkan kolom batas untuk{' '}
            <span className="font-medium text-foreground">tanpa batas</span>.
            Rak dengan batas akan menolak inbound/transfer yang melebihi
            kapasitasnya.
          </p>
        </div>
        <Button onClick={fetchData} className="items-center justify-center gap-2 self-start lg:self-auto">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Segarkan
        </Button>
      </div>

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
          <CardTitle className="text-base">Daftar Rak &amp; Batas Qty</CardTitle>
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
                  {racks.map((rack) => (
                    <TableRow
                      key={rack.rackId}
                      className="odd:bg-muted/30 hover:bg-accent/60 transition-colors"
                    >
                      <TableCell className="font-mono text-sm font-medium">
                        {rack.rackId}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {rack.jenisLokasi}
                      </TableCell>
                      <TableCell className="text-center text-sm">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
                            rack.entitas === 'BBB'
                              ? 'bg-amber-100 text-amber-800 border-amber-200'
                              : 'bg-sky-100 text-sky-800 border-sky-200'
                          }`}
                        >
                          {rack.entitas}
                        </span>
                      </TableCell>
                      <TableCell className="text-center text-sm">
                        <Badge variant={rack.status === 'Active' ? 'secondary' : 'outline'}>
                          {rack.status}
                        </Badge>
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
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
