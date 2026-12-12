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
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  PackageSearch,
  RefreshCw,
  Search,
  Pencil,
  AlertTriangle,
  Info,
  Loader2,
  Save,
  Ruler,
  Weight,
} from 'lucide-react';

interface ProductDetail {
  skuId: string;
  namaBarang: string;
  satuan: string;
  kategori: string;
  status: string;
  entitas: string;
  barcode: string;
  gramasiGram: number | null;
  panjangCm: number | null;
  lebarCm: number | null;
  tinggiCm: number | null;
  volumeMl: number | null;
  merek: string;
  deskripsi: string;
}

const ENTITY_OPTIONS = [
  { value: 'ALL', label: 'Semua Entitas' },
  { value: 'BBB', label: 'BBB' },
  { value: 'BBT', label: 'BBT' },
] as const;

function fmtNum(n: number | null | undefined): string {
  if (n === null || n === undefined) return '-';
  return Number(n).toLocaleString('id-ID', { maximumFractionDigits: 2 });
}

function computedVolume(p: number | null, l: number | null, t: number | null): number | null {
  if (p === null || l === null || t === null) return null;
  return p * l * t;
}

function displayVolume(item: ProductDetail): string {
  const cv = computedVolume(item.panjangCm, item.lebarCm, item.tinggiCm);
  if (cv !== null) return `${fmtNum(cv)} cm³`;
  if (item.volumeMl !== null) return `${fmtNum(item.volumeMl)} ml`;
  return '-';
}

function dimensiText(item: ProductDetail): string {
  const p = fmtNum(item.panjangCm);
  const l = fmtNum(item.lebarCm);
  const t = fmtNum(item.tinggiCm);
  if (p === '-' && l === '-' && t === '-') return '-';
  return `${p} × ${l} × ${t}`;
}

export default function ProductDetailPage() {
  const { data: session } = useSession();
  const role = (session?.user as any)?.role as string | undefined;
  const canEdit = role === 'super-admin' || role === 'manager';

  const [items, setItems] = useState<ProductDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  // Edit dialog state
  const [editing, setEditing] = useState<ProductDetail | null>(null);
  const [fGramasi, setFGramasi] = useState('');
  const [fPanjang, setFPanjang] = useState('');
  const [fLebar, setFLebar] = useState('');
  const [fTinggi, setFTinggi] = useState('');
  const [fVolumeMl, setFVolumeMl] = useState('');
  const [fMerek, setFMerek] = useState('');
  const [fDeskripsi, setFDeskripsi] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/catalog?ent=${entityFilter}`);
      if (!res.ok) throw new Error('Gagal memuat data produk');
      const json = await res.json();
      setItems(Array.isArray(json) ? json : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat data produk');
    } finally {
      setLoading(false);
    }
  }, [entityFilter]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const displayed = useMemo(() => {
    if (!search) return items;
    const q = search.toLowerCase();
    return items.filter(
      (it) =>
        it.namaBarang.toLowerCase().includes(q) ||
        it.skuId.toLowerCase().includes(q) ||
        it.barcode.toLowerCase().includes(q) ||
        (it.merek || '').toLowerCase().includes(q) ||
        it.kategori.toLowerCase().includes(q)
    );
  }, [items, search]);

  const openEdit = (item: ProductDetail) => {
    setEditing(item);
    setFGramasi(item.gramasiGram === null ? '' : String(item.gramasiGram));
    setFPanjang(item.panjangCm === null ? '' : String(item.panjangCm));
    setFLebar(item.lebarCm === null ? '' : String(item.lebarCm));
    setFTinggi(item.tinggiCm === null ? '' : String(item.tinggiCm));
    setFVolumeMl(item.volumeMl === null ? '' : String(item.volumeMl));
    setFMerek(item.merek || '');
    setFDeskripsi(item.deskripsi || '');
    setSaveError(null);
    setSaveSuccess(false);
  };

  const liveVolume = computedVolume(
    fPanjang.trim() === '' ? null : Number(fPanjang),
    fLebar.trim() === '' ? null : Number(fLebar),
    fTinggi.trim() === '' ? null : Number(fTinggi)
  );

  const handleSave = async () => {
    if (!editing) return;
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(false);
    try {
      const res = await fetch('/api/catalog', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skuId: editing.skuId,
          gramasiGram: fGramasi.trim(),
          panjangCm: fPanjang.trim(),
          lebarCm: fLebar.trim(),
          tinggiCm: fTinggi.trim(),
          volumeMl: fVolumeMl.trim(),
          merek: fMerek,
          deskripsi: fDeskripsi,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menyimpan detail produk');
      setSaveSuccess(true);
      fetchData();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Gagal menyimpan detail produk');
    } finally {
      setSaving(false);
    }
  };

  const filledCount = items.filter(
    (it) => it.gramasiGram !== null || it.panjangCm !== null || it.deskripsi
  ).length;

  return (
    <div className="p-6 space-y-5 max-w-[1600px] mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <PackageSearch className="h-6 w-6 text-primary" /> Detail Informasi Produk
          </h1>
          <p className="text-muted-foreground mt-1">
            Gramasi, dimensi, volume, merek, dan deskripsi setiap produk.
            Klik <span className="font-medium text-foreground">Detail</span>{' '}
            untuk melihat/mengubah spesifikasi produk.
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
              <Label htmlFor="pd-entity">Entitas</Label>
              <Select value={entityFilter} onValueChange={setEntityFilter}>
                <SelectTrigger id="pd-entity">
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
              <Label htmlFor="pd-search">Cari Produk</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  id="pd-search"
                  placeholder="Ketik nama barang, SKU ID, barcode, atau merek..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9"
                />
              </div>
            </div>
          </div>
          <p className="text-xs text-muted-foreground mt-3">
            Menampilkan {displayed.length} produk — {filledCount} produk sudah
            memiliki detail terisi
            {!canEdit && ' (mode lihat saja untuk peran Anda)'}
          </p>
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Ruler className="h-5 w-5 text-primary" /> Spesifikasi Produk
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
          ) : displayed.length === 0 ? (
            <div className="text-center py-14 text-muted-foreground">
              <Info className="h-10 w-10 mx-auto mb-3 opacity-50" />
              <p>Tidak ada produk yang cocok dengan filter.</p>
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[560px] overflow-y-auto rounded-lg border border-border">
              <Table>
                <TableHeader className="sticky top-0 bg-popover/95 backdrop-blur-md z-10">
                  <TableRow>
                    <TableHead className="w-28">SKU ID</TableHead>
                    <TableHead>Nama Barang</TableHead>
                    <TableHead className="w-24 text-center">Entitas</TableHead>
                    <TableHead className="w-32">Kategori</TableHead>
                    <TableHead className="w-24 text-center">Satuan</TableHead>
                    <TableHead className="w-28 text-right">Gramasi</TableHead>
                    <TableHead className="w-44 text-center">Dimensi (cm)</TableHead>
                    <TableHead className="w-32 text-right">Volume</TableHead>
                    <TableHead className="w-36">Merek</TableHead>
                    <TableHead className="w-28 text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {displayed.map((item) => (
                    <TableRow
                      key={item.skuId}
                      className="odd:bg-muted/30 hover:bg-accent/60 transition-colors"
                    >
                      <TableCell className="font-mono text-xs">{item.skuId}</TableCell>
                      <TableCell className="text-sm font-medium">
                        {item.namaBarang}
                        {item.deskripsi && (
                          <p className="text-xs text-muted-foreground line-clamp-1">
                            {item.deskripsi}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="text-center text-sm">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
                            item.entitas === 'BBB'
                              ? 'bg-amber-100 text-amber-800 border-amber-200'
                              : 'bg-sky-100 text-sky-800 border-sky-200'
                          }`}
                        >
                          {item.entitas}
                        </span>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{item.kategori}</TableCell>
                      <TableCell className="text-center text-sm">{item.satuan}</TableCell>
                      <TableCell className="text-right text-sm">
                        {item.gramasiGram === null ? '-' : `${fmtNum(item.gramasiGram)} g`}
                      </TableCell>
                      <TableCell className="text-center text-sm font-mono">
                        {dimensiText(item)}
                      </TableCell>
                      <TableCell className="text-right text-sm">{displayVolume(item)}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{item.merek || '-'}</TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openEdit(item)}
                          className="gap-1.5"
                        >
                          <Pencil className="h-3.5 w-3.5" /> Detail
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

      {/* Detail / Edit Dialog */}
      <Dialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        <DialogContent className="sm:max-w-[620px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PackageSearch className="h-5 w-5" /> Detail Informasi Produk
            </DialogTitle>
            <DialogDescription>
              {editing?.namaBarang} ({editing?.skuId}) — {editing?.entitas} ·{' '}
              {editing?.kategori} · per {editing?.satuan}
            </DialogDescription>
          </DialogHeader>

          {editing && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="pd-gramasi" className="flex items-center gap-1.5">
                    <Weight className="h-3.5 w-3.5" /> Gramasi (gram)
                  </Label>
                  <Input
                    id="pd-gramasi"
                    type="number"
                    min={0}
                    step="any"
                    placeholder="cth. 250"
                    value={fGramasi}
                    onChange={(e) => setFGramasi(e.target.value)}
                    disabled={saving || !canEdit}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pd-volume-ml">Volume Manual (ml)</Label>
                  <Input
                    id="pd-volume-ml"
                    type="number"
                    min={0}
                    step="any"
                    placeholder="Opsional — dihitung dari dimensi bila kosong"
                    value={fVolumeMl}
                    onChange={(e) => setFVolumeMl(e.target.value)}
                    disabled={saving || !canEdit}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label className="flex items-center gap-1.5">
                  <Ruler className="h-3.5 w-3.5" /> Dimensi per Satuan (cm)
                </Label>
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="pd-panjang" className="text-xs text-muted-foreground">Panjang</Label>
                    <Input
                      id="pd-panjang"
                      type="number"
                      min={0}
                      step="any"
                      placeholder="P"
                      value={fPanjang}
                      onChange={(e) => setFPanjang(e.target.value)}
                      disabled={saving || !canEdit}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pd-lebar" className="text-xs text-muted-foreground">Lebar</Label>
                    <Input
                      id="pd-lebar"
                      type="number"
                      min={0}
                      step="any"
                      placeholder="L"
                      value={fLebar}
                      onChange={(e) => setFLebar(e.target.value)}
                      disabled={saving || !canEdit}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pd-tinggi" className="text-xs text-muted-foreground">Tinggi</Label>
                    <Input
                      id="pd-tinggi"
                      type="number"
                      min={0}
                      step="any"
                      placeholder="T"
                      value={fTinggi}
                      onChange={(e) => setFTinggi(e.target.value)}
                      disabled={saving || !canEdit}
                    />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Volume terhitung (P × L × T):{' '}
                  <span className="font-semibold text-foreground">
                    {liveVolume !== null && Number.isFinite(liveVolume)
                      ? `${liveVolume.toLocaleString('id-ID', { maximumFractionDigits: 2 })} cm³`
                      : 'lengkapi P, L, dan T'}
                  </span>
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="pd-merek">Merek</Label>
                <Input
                  id="pd-merek"
                  placeholder="cth. Vittoria"
                  value={fMerek}
                  onChange={(e) => setFMerek(e.target.value)}
                  disabled={saving || !canEdit}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="pd-deskripsi">Deskripsi / Keterangan</Label>
                <Textarea
                  id="pd-deskripsi"
                  placeholder="Keterangan tambahan produk (bahan, kemasan, catatan penyimpanan, dll.)"
                  value={fDeskripsi}
                  onChange={(e) => setFDeskripsi(e.target.value)}
                  disabled={saving || !canEdit}
                  rows={3}
                />
              </div>

              {!canEdit && (
                <p className="text-xs text-muted-foreground">
                  Peran Anda hanya dapat melihat detail (untuk mengubah, gunakan
                  akun Super Admin/Manager).
                </p>
              )}

              {saveError && (
                <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">
                  {saveError}
                </div>
              )}
              {saveSuccess && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm rounded-lg">
                  Detail produk berhasil disimpan.
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditing(null)}
              disabled={saving}
            >
              Tutup
            </Button>
            {canEdit && !saveSuccess && (
              <Button type="button" onClick={handleSave} disabled={saving}>
                {saving ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Save className="mr-2 h-4 w-4" />
                )}
                {saving ? 'Menyimpan...' : 'Simpan'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
