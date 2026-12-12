'use client';

import { useState, useEffect, useCallback, Suspense } from 'react';
import { useEntity } from '@/hooks/useEntity';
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
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  PackageCheck,
  RefreshCw,
  Download,
  AlertTriangle,
  FileText,
  Info,
  ChevronDown,
  ChevronUp,
  CalendarDays,
  Globe,
} from 'lucide-react';
import { format } from 'date-fns';
import { id } from 'date-fns/locale';

interface OutboundItem {
  skuName: string;
  rackId: string;
  qty: number;
  expiredDate: string;
  status: string;
}

interface OutboundTransaction {
  pickingListNo: string;
  entitas: string;
  status: string;
  date: string;
  items: OutboundItem[];
  totalItems: number;
  totalQty: number;
}

interface OutboundResponse {
  entity: string;
  transactions: OutboundTransaction[];
  totals: {
    transactionCount: number;
    totalQty: number;
    totalItems: number;
  };
}

function OutboundRekapContent() {
  const [data, setData] = useState<OutboundResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Entity follows the global sidebar selector (no per-page chooser).
  const { entity: entityFilter } = useEntity();
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [selectedTx, setSelectedTx] = useState<OutboundTransaction | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ ent: entityFilter });
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      const res = await fetch(`/api/outbound/history?${params.toString()}`);
      if (!res.ok) throw new Error('Gagal memuat riwayat outbound');
      const json = await res.json();
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat riwayat outbound');
    } finally {
      setLoading(false);
    }
  }, [entityFilter, fromDate, toDate]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const toggleExpand = (no: string) => {
    setExpanded((prev) => ({ ...prev, [no]: !prev[no] }));
  };

  const handleExport = (pickingListNo: string) => {
    window.open(`/api/outbound/export/${encodeURIComponent(pickingListNo)}`, '_blank');
  };

  if (loading) {
    return (
      <div className="p-6 max-w-[1600px] mx-auto">
        <div className="flex justify-center items-center h-64">
          <RefreshCw className="h-8 w-8 animate-spin text-primary" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 max-w-[1600px] mx-auto">
        <Card className="border-destructive/50 bg-destructive/10">
          <CardHeader className="flex flex-row items-center space-x-2">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            <span className="text-destructive font-medium">Gagal memuat data</span>
          </CardHeader>
          <CardContent>{error}</CardContent>
        </Card>
      </div>
    );
  }

  const totals = data?.totals ?? { transactionCount: 0, totalQty: 0, totalItems: 0 };
  const transactions = data?.transactions ?? [];

  return (
    <div className="p-6 space-y-6 max-w-[1600px] mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <PackageCheck className="h-6 w-6" /> Outbound
          </h1>
          <p className="text-muted-foreground mt-1">
            Daftar outbound dari Picking List Generator yang sudah selesai/submit.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 sm:shrink-0">
          <Button onClick={fetchData} className="items-center justify-center gap-2">
            <RefreshCw className="h-4 w-4" /> Segarkan
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Transaksi</CardTitle>
            <FileText className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{totals.transactionCount}</div>
            <p className="text-xs text-muted-foreground">Picking list selesai</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Item</CardTitle>
            <PackageCheck className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{totals.totalItems}</div>
            <p className="text-xs text-muted-foreground">Baris picking</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Qty Keluar</CardTitle>
            <Download className="h-4 w-4 text-destructive" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-destructive">-{totals.totalQty}</div>
            <p className="text-xs text-muted-foreground">Unit outbound</p>
          </CardContent>
        </Card>
      </div>

      {/* Filter */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium">Filter Transaksi</CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="space-y-2">
              <Label>Entitas Aktif</Label>
              <div className="flex h-9 items-center gap-2 rounded-md border border-input bg-muted/40 px-3 text-sm">
                <Globe className="h-4 w-4 text-muted-foreground" />
                <span className="font-medium">
                  {entityFilter === 'ALL' ? 'Semua Entitas' : entityFilter}
                </span>
                <span className="text-xs text-muted-foreground">(dari sidebar)</span>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="out-from" className="flex items-center gap-1">
                <CalendarDays className="h-3 w-3" /> Dari Tanggal
              </Label>
              <Input
                id="out-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="out-to" className="flex items-center gap-1">
                <CalendarDays className="h-3 w-3" /> Sampai Tanggal
              </Label>
              <Input
                id="out-to"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>
            <div className="space-y-2 flex items-end">
              <Button
                variant="outline"
                className="w-full"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                }}
              >
                Reset Tanggal
              </Button>
            </div>
          </div>
          {(fromDate || toDate) && (
            <p className="text-xs text-muted-foreground mt-2">
              Menampilkan outbound tanggal {fromDate || '...'} s/d {toDate || '...'}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Transactions Table */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <div className="flex items-center gap-2">
            <CardTitle className="text-sm font-medium">Riwayat Outbound Selesai</CardTitle>
            <Badge variant="outline" className="text-xs">
              {transactions.length} transaksi
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          {transactions.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <Info className="h-10 w-10 mx-auto mb-4 opacity-50" />
              <p>
                Belum ada outbound selesai. Selesaikan Picking List Generator
                terlebih dahulu — data akan muncul di sini secara otomatis.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10" />
                    <TableHead>Picking List No</TableHead>
                    <TableHead className="text-center">Entitas</TableHead>
                    <TableHead className="text-center">Tanggal</TableHead>
                    <TableHead className="text-right">Jumlah Item</TableHead>
                    <TableHead className="text-right">Total Qty</TableHead>
                    <TableHead className="text-center">Status</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {transactions.map((tx) => {
                    const isOpen = !!expanded[tx.pickingListNo];
                    return (
                      <>
                        <TableRow key={tx.pickingListNo} className="hover:bg-muted/50">
                          <TableCell>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => toggleExpand(tx.pickingListNo)}
                            >
                              {isOpen ? (
                                <ChevronUp className="h-4 w-4" />
                              ) : (
                                <ChevronDown className="h-4 w-4" />
                              )}
                            </Button>
                          </TableCell>
                          <TableCell className="font-mono text-sm">{tx.pickingListNo}</TableCell>
                          <TableCell className="text-center text-sm">{tx.entitas}</TableCell>
                          <TableCell className="text-center text-sm">
                            {tx.date
                              ? format(new Date(tx.date), 'dd MMM yyyy HH:mm', { locale: id })
                              : '-'}
                          </TableCell>
                          <TableCell className="text-right text-sm">{tx.totalItems}</TableCell>
                          <TableCell className="text-right text-sm font-medium text-destructive">
                            -{tx.totalQty}
                          </TableCell>
                          <TableCell className="text-center text-sm">
                            <Badge variant="secondary">{tx.status}</Badge>
                          </TableCell>
                          <TableCell className="text-right text-sm">
                            <div className="flex justify-end gap-1">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setSelectedTx(tx)}
                              >
                                Detail
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleExport(tx.pickingListNo)}
                              >
                                <Download className="h-3 w-3" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                        {isOpen && (
                          <TableRow key={`${tx.pickingListNo}-items`}>
                            <TableCell colSpan={8} className="bg-muted/30 p-3">
                              <Table>
                                <TableHeader>
                                  <TableRow>
                                    <TableHead>SKU</TableHead>
                                    <TableHead>Rak</TableHead>
                                    <TableHead className="text-right">Qty</TableHead>
                                    <TableHead>Tanggal Kadaluwarsa</TableHead>
                                    <TableHead>Status</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {tx.items.map((it, idx) => (
                                    <TableRow key={idx}>
                                      <TableCell className="text-sm">{it.skuName}</TableCell>
                                      <TableCell className="font-mono text-sm">{it.rackId}</TableCell>
                                      <TableCell className="text-right text-sm">{it.qty}</TableCell>
                                      <TableCell className="text-sm">{it.expiredDate}</TableCell>
                                      <TableCell className="text-sm">{it.status}</TableCell>
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                            </TableCell>
                          </TableRow>
                        )}
                      </>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Detail Dialog */}
      <Dialog open={selectedTx !== null} onOpenChange={() => setSelectedTx(null)}>
        <DialogContent className="sm:max-w-[700px]">
          <DialogHeader>
            <DialogTitle>Detail Outbound</DialogTitle>
            <DialogDescription>
              Picking List {selectedTx?.pickingListNo} — {selectedTx?.totalQty} unit
              keluar ({selectedTx?.totalItems} item)
            </DialogDescription>
          </DialogHeader>
          {selectedTx && (
            <div className="space-y-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>No</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead>Rak</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead>Tanggal Kadaluwarsa</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {selectedTx.items.map((it, idx) => (
                    <TableRow key={idx}>
                      <TableCell className="text-sm">{idx + 1}</TableCell>
                      <TableCell className="text-sm">{it.skuName}</TableCell>
                      <TableCell className="font-mono text-sm">{it.rackId}</TableCell>
                      <TableCell className="text-right text-sm">{it.qty}</TableCell>
                      <TableCell className="text-sm">{it.expiredDate}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <DialogFooter>
                <Button onClick={() => handleExport(selectedTx.pickingListNo)}>
                  <Download className="mr-2 h-4 w-4" /> Export Excel
                </Button>
                <Button variant="outline" onClick={() => setSelectedTx(null)}>
                  Tutup
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function OutboundRekapPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 max-w-[1600px] mx-auto">
          <div className="flex justify-center items-center h-64">
            <RefreshCw className="h-8 w-8 animate-spin text-primary" />
          </div>
        </div>
      }
    >
      <OutboundRekapContent />
    </Suspense>
  );
}
