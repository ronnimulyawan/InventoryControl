'use client';

import { useState, useEffect } from 'react';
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
import {
  PackageCheck,
  Loader2,
  AlertTriangle,
  Download,
  Printer,
  FileSpreadsheet,
  Send,
  CheckCircle2,
  MapPin,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { downloadWorkbook } from '@/lib/download-xlsx';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import type { PackingList } from '@/lib/order-outlet';

const STATUS_PILL: Record<string, string> = {
  SIAP_KIRIM: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  TERKIRIM: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
};

export default function PackingListClient() {
  const [list, setList] = useState<PackingList[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<PackingList | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [videoUploading, setVideoUploading] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);

  async function load(silent = false) {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const res = await fetch('/api/packing?limit=200', { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        if (!silent) setError(json?.error || 'Gagal memuat packing list.');
      } else {
        setList(Array.isArray(json) ? json : []);
        if (silent) setError(null);
      }
    } catch {
      if (!silent) setError('Gagal memuat packing list.');
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  useRealtimeSync(() => load(true), { intervalMs: 2500 });

  async function markShipped(packing: PackingList) {
    if (!packing.videoUrl) {
      setVideoError('Video packing wajib diunggah sebelum submit.');
      return;
    }
    try {
      const res = await fetch(`/api/packing/${encodeURIComponent(packing.packingNumber)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'TERKIRIM' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal memperbarui status');
      setSelected(data);
      load();
    } catch (e: any) {
      setVideoError(e.message || 'Gagal memperbarui status');
    }
  }

  async function handleVideoUpload(packing: PackingList, file: File) {
    if (!file.type.startsWith('video/')) {
      setVideoError('File harus berupa video.');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setVideoError('Ukuran video maksimal 50 MB.');
      return;
    }
    setVideoUploading(true);
    setVideoError(null);
    try {
      const reader = new FileReader();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Gagal membaca file'));
        reader.readAsDataURL(file);
      });
      const res = await fetch(`/api/packing/${encodeURIComponent(packing.packingNumber)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoUrl: dataUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal mengunggah video');
      setSelected(data);
      load();
    } catch (e: any) {
      setVideoError(e.message || 'Gagal mengunggah video');
    } finally {
      setVideoUploading(false);
    }
  }

  function downloadExcel(p: PackingList) {
    try {
    const aoa: any[][] = [
      ['PACKING LIST', p.packingNumber],
      ['Nomor DO', p.doNumber],
      ['Picking List', p.pickingListNo],
      ['Outlet', p.outletNama],
      ['Cluster', p.cluster || '-'],
      ['Entitas', p.entitas],
      ['Dipacking Oleh', p.dibuatOleh],
      ['Status', p.status],
      [],
      ['No', 'Nama Barang', 'Qty Dipacking', 'Satuan', 'Rak Asal', 'Tanggal Kedaluwarsa'],
      ...p.items.map((it, i) => [i + 1, it.skuName, it.qtyPicked, it.satuan, it.rackId, it.expiredDate]),
      [],
      ['TOTAL', '', p.totalQty],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, p.packingNumber);
    downloadWorkbook(wb, `${p.packingNumber}.xlsx`);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : 'Gagal mengunduh Excel packing list');
    }
  }

  function handlePrint(p: PackingList) {
    setSelected(p);
    setDetailOpen(false);
    setTimeout(() => window.print(), 350);
  }

  // Kelompokkan packing list berdasarkan nama outlet (1 outlet = 1 daftar).
  const outletGroups = (() => {
    const map = new Map<string, PackingList[]>();
    for (const p of list) {
      const key = (p.outletNama || '-').trim() || '-';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(p);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  })();

  return (
    <div className="p-6 space-y-6 max-w-[1600px] mx-auto">
      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #packing-print-area,
          #packing-print-area * {
            visibility: visible;
          }
          #packing-print-area {
            position: absolute;
            inset: 0;
            display: block !important;
          }
        }
      `}</style>

      <div className="print:hidden">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <PackageCheck className="h-6 w-6 text-primary" /> Packing List
          </h1>
        </div>

        {error && (
          <div className="mt-4 flex items-center gap-2 p-3 bg-destructive/10 border border-destructive/20 text-destructive rounded-lg text-sm">
            <AlertTriangle className="h-4 w-4 flex-shrink-0" /> {error}
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-12"><Loader2 className="h-7 w-7 animate-spin text-primary" /></div>
        ) : list.length === 0 ? (
          <Card className="mt-4">
            <CardContent className="text-center py-12 text-sm text-muted-foreground">
              Belum ada packing list. Packing list terbit setelah Picker mencentang item picking lalu menekan Generate Packing List.
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-5 mt-4">
            {outletGroups.map(([outletName, group]) => {
              const totalQty = group.reduce((s, p) => s + (p.totalQty || 0), 0);
              return (
                <Card key={outletName} className="overflow-hidden">
                  <CardHeader className="pb-3 border-b border-border bg-muted/20">
                    <CardTitle className="text-base flex items-center justify-between gap-2 flex-wrap">
                      <span className="flex items-center gap-2">
                        <MapPin className="h-4 w-4 text-primary" />
                        <span className="font-bold">Outlet: {outletName}</span>
                      </span>
                      <span className="text-xs font-normal text-muted-foreground">
                        {group.length} packing list · total {totalQty.toLocaleString('id-ID')} qty
                      </span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Nomor Packing</TableHead>
                            <TableHead>DO</TableHead>
                            <TableHead>Picking List</TableHead>
                            <TableHead>Cluster</TableHead>
                            <TableHead className="text-right">Total Qty</TableHead>
                            <TableHead>Picker</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead className="text-right">Aksi</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {group.map((p) => (
                            <TableRow key={p.id} className="hover:bg-accent/50">
                              <TableCell className="font-mono font-semibold">{p.packingNumber}</TableCell>
                              <TableCell className="font-mono">{p.doNumber || '-'}</TableCell>
                              <TableCell className="font-mono">{p.pickingListNo}</TableCell>
                              <TableCell className="font-medium">{p.cluster || '-'}</TableCell>
                              <TableCell className="text-right">{p.totalQty.toLocaleString('id-ID')}</TableCell>
                              <TableCell>{p.dibuatOleh || '-'}</TableCell>
                              <TableCell>
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${STATUS_PILL[p.status] || STATUS_PILL.SIAP_KIRIM}`}>
                                  {p.status.replace(/_/g, ' ')}
                                </span>
                              </TableCell>
                              <TableCell className="text-right whitespace-nowrap">
                                <Button size="sm" variant="outline" onClick={() => { setSelected(p); setDetailOpen(true); }}>
                                  Detail
                                </Button>{' '}
                                {p.status === 'SIAP_KIRIM' && (
                                  <Button size="sm" onClick={() => markShipped(p)} className="gap-1">
                                    <Send className="h-3.5 w-3.5" /> Terkirim
                                  </Button>
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="sm:max-w-[720px] max-h-[90vh] overflow-y-auto print:hidden">
          <DialogHeader>
            <DialogTitle className="font-mono">{selected?.packingNumber}</DialogTitle>
            <DialogDescription>
              DO {selected?.doNumber || '-'} • Picking {selected?.pickingListNo} • Outlet {selected?.outletNama} ({selected?.entitas}) • Cluster {selected?.cluster || '-'}
            </DialogDescription>
          </DialogHeader>
          {selected && (
            <Table>
              <TableHeader><TableRow>
                <TableHead>Nama Barang</TableHead>
                <TableHead className="text-right">Qty Dipacking</TableHead>
                <TableHead>Satuan</TableHead>
                <TableHead>Rak Asal</TableHead>
                <TableHead>Kedaluwarsa</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {selected.items.map((it, i) => (
                  <TableRow key={`${it.skuName}-${it.rackId}-${i}`}>
                    <TableCell className="font-medium">{it.skuName}</TableCell>
                    <TableCell className="text-right">{it.qtyPicked.toLocaleString('id-ID')}</TableCell>
                    <TableCell>{it.satuan}</TableCell>
                    <TableCell>{it.rackId}</TableCell>
                    <TableCell>{it.expiredDate || '-'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <div className="text-right font-bold">
            Total: {selected?.totalQty.toLocaleString('id-ID')} unit
          </div>
          {selected && selected.status === 'SIAP_KIRIM' && (
            <div className="space-y-2 border-t pt-3">
              <p className="text-sm font-semibold">Video Packing (wajib sebelum submit)</p>
              {selected.videoUrl ? (
                <div className="flex items-center gap-2 text-sm text-emerald-600">
                  <CheckCircle2 className="h-4 w-4" /> Video sudah diunggah
                  <a href={selected.videoUrl} target="_blank" rel="noreferrer" className="underline text-primary">
                    Lihat video
                  </a>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Belum ada video. Unggah video packing untuk mengaktifkan tombol submit.</p>
              )}
              <div className="flex items-center gap-2 flex-wrap">
                <Input
                  type="file"
                  accept="video/*"
                  disabled={videoUploading}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f && selected) handleVideoUpload(selected, f);
                    e.target.value = '';
                  }}
                />
                {videoUploading && <Loader2 className="h-4 w-4 animate-spin" />}
              </div>
              {videoError && <p className="text-xs text-destructive">{videoError}</p>}
            </div>
          )}
          <DialogFooter className="gap-2 flex-wrap">
            {selected && (
              <>
                <Button variant="outline" onClick={() => downloadExcel(selected)} className="gap-1.5">
                  <FileSpreadsheet className="h-4 w-4" /> Download Excel
                </Button>
                <Button variant="outline" onClick={() => handlePrint(selected)} className="gap-1.5">
                  <Printer className="h-4 w-4" /> Cetak / Simpan PDF
                </Button>
                {selected.status === 'SIAP_KIRIM' && (
                  <Button
                    onClick={() => markShipped(selected)}
                    disabled={!selected.videoUrl}
                    className="gap-1.5"
                    title={!selected.videoUrl ? 'Unggah video packing terlebih dahulu' : ''}
                  >
                    <Send className="h-4 w-4" /> Tandai Terkirim
                  </Button>
                )}
              </>
            )}
            <Button variant="outline" onClick={() => setDetailOpen(false)}>Tutup</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Area cetak packing list */}
      {selected && (
        <div id="packing-print-area" className="hidden print:block bg-white text-black p-8">
          <div style={{ borderBottom: '3px solid #222', paddingBottom: 12, marginBottom: 16 }}>
            <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>PACKING LIST</h1>
            <p style={{ margin: '4px 0 0', fontSize: 13 }}>
              Nomor: <strong>{selected.packingNumber}</strong> • DO: {selected.doNumber || '-'} • Picking: {selected.pickingListNo}
            </p>
          </div>
          <div style={{ fontSize: 13, marginBottom: 16 }}>
            <p style={{ margin: 0, fontWeight: 700 }}>Outlet Tujuan:</p>
            <p style={{ margin: '2px 0' }}>{selected.outletNama} ({selected.entitas})</p>
            <p style={{ margin: 0 }}><strong>Cluster:</strong> {selected.cluster || '-'}</p>
            <p style={{ margin: 0 }}>Dipacking oleh: {selected.dibuatOleh || '-'} • Status: {selected.status.replace(/_/g, ' ')}</p>
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr>
                <th style={{ border: '1px solid #444', padding: 6, textAlign: 'left' }}>No</th>
                <th style={{ border: '1px solid #444', padding: 6, textAlign: 'left' }}>Nama Barang</th>
                <th style={{ border: '1px solid #444', padding: 6, textAlign: 'right' }}>Qty Dipacking</th>
                <th style={{ border: '1px solid #444', padding: 6, textAlign: 'left' }}>Satuan</th>
                <th style={{ border: '1px solid #444', padding: 6, textAlign: 'left' }}>Rak Asal</th>
                <th style={{ border: '1px solid #444', padding: 6, textAlign: 'left' }}>Kedaluwarsa</th>
              </tr>
            </thead>
            <tbody>
              {selected.items.map((it, i) => (
                <tr key={i}>
                  <td style={{ border: '1px solid #444', padding: 6 }}>{i + 1}</td>
                  <td style={{ border: '1px solid #444', padding: 6 }}>{it.skuName}</td>
                  <td style={{ border: '1px solid #444', padding: 6, textAlign: 'right' }}>{it.qtyPicked.toLocaleString('id-ID')}</td>
                  <td style={{ border: '1px solid #444', padding: 6 }}>{it.satuan}</td>
                  <td style={{ border: '1px solid #444', padding: 6 }}>{it.rackId}</td>
                  <td style={{ border: '1px solid #444', padding: 6 }}>{it.expiredDate || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ textAlign: 'right', fontWeight: 700, fontSize: 14 }}>
            Total: {selected.totalQty.toLocaleString('id-ID')} unit
          </p>
          <div style={{ marginTop: 40, fontSize: 13, display: 'flex', justifyContent: 'space-between' }}>
            <div>
              <p style={{ margin: 0 }}>Dipacking oleh,</p>
              <p style={{ marginTop: 56, marginBottom: 0 }}>({selected.dibuatOleh || 'Picker'})</p>
            </div>
            <div>
              <p style={{ margin: 0 }}>Diterima Outlet,</p>
              <p style={{ marginTop: 56, marginBottom: 0 }}>( ______________________ )</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
