'use client';

import { useState, useEffect, useCallback } from 'react';
import { useEntity } from '@/hooks/useEntity';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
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
import {
  History,
  RefreshCw,
  Search,
  CalendarDays,
  AlertTriangle,
  Info,
} from 'lucide-react';
import { format } from 'date-fns';
import { id } from 'date-fns/locale';

interface InboundTransaction {
  timestamp: string;
  date: string;
  skuName: string;
  rackId: string;
  qty: number;
  expiredDate: string;
  sjNumber: string;
  entitas: string;
  remarks: string;
}

export default function InboundHistory() {
  const [transactions, setTransactions] = useState<InboundTransaction[]>([]);
  const [totalQty, setTotalQty] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Entity follows the global sidebar selector.
  const { entity: entityFilter } = useEntity();
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');

  const fetchData = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const params = new URLSearchParams({ ent: entityFilter });
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      const res = await fetch(`/api/inbound/history?${params.toString()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Gagal memuat riwayat inbound');
      const json = await res.json();
      setTransactions(json.transactions || []);
      setTotalQty(json.totals?.totalQty ?? 0);
      if (silent) setError(null);
    } catch (e) {
      if (!silent) setError(e instanceof Error ? e.message : 'Gagal memuat riwayat inbound');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [entityFilter, fromDate, toDate]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useRealtimeSync(() => fetchData(true), { intervalMs: 3000 });

  const displayed = search
    ? transactions.filter(
        (t) =>
          t.skuName.toLowerCase().includes(search.toLowerCase()) ||
          t.rackId.toLowerCase().includes(search.toLowerCase()) ||
          t.sjNumber.toLowerCase().includes(search.toLowerCase())
      )
    : transactions;

  return (
    <Card className="mt-6">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <History className="h-5 w-5" /> Riwayat Transaksi Barang Masuk (Inbound)
        </CardTitle>
        <Button
          size="sm"
          variant="outline"
          onClick={() => fetchData()}
          disabled={loading}
          className="gap-2"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          Segarkan
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Filters: Entitas + Rentang Tanggal + Pencarian */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          <div className="space-y-2">
            <Label htmlFor="inb-from" className="flex items-center gap-1">
              <CalendarDays className="h-3 w-3" /> Dari Tanggal
            </Label>
            <Input
              id="inb-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="inb-to" className="flex items-center gap-1">
              <CalendarDays className="h-3 w-3" /> Sampai Tanggal
            </Label>
            <Input
              id="inb-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>
          <div className="space-y-2 md:col-span-3">
            <Label htmlFor="inb-search">Cari SKU / Rak / No SJ</Label>
            <div className="relative">
              <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                id="inb-search"
                placeholder="Ketik kata kunci..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span>
            Entitas {entityFilter === 'ALL' ? 'Semua' : entityFilter} · Menampilkan{' '}
            <span className="font-semibold text-foreground">{displayed.length}</span>{' '}
            transaksi — total masuk{' '}
            <span className="font-semibold text-emerald-600">+{totalQty}</span> unit
            {fromDate || toDate
              ? ` (${fromDate || '...'} s/d ${toDate || '...'})`
              : ''}
          </span>
        </div>

        {error ? (
          <div className="flex items-center gap-2 p-4 rounded-lg border border-destructive/20 bg-destructive/10 text-destructive text-sm">
            <AlertTriangle className="h-4 w-4" /> {error}
          </div>
        ) : loading ? (
          <div className="flex justify-center py-10">
            <RefreshCw className="h-6 w-6 animate-spin text-primary" />
          </div>
        ) : displayed.length === 0 ? (
          <div className="text-center py-10 text-muted-foreground">
            <Info className="h-8 w-8 mx-auto mb-2 opacity-50" />
            <p>Tidak ada transaksi inbound pada rentang tanggal ini.</p>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tanggal</TableHead>
                  <TableHead>SKU / Nama Barang</TableHead>
                  <TableHead className="text-center">Entitas</TableHead>
                  <TableHead>Rak</TableHead>
                  <TableHead className="text-right">Qty Masuk</TableHead>
                  <TableHead className="text-center">Tanggal Kadaluwarsa</TableHead>
                  <TableHead>No SJ</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {displayed.map((t, idx) => (
                  <TableRow key={idx} className="hover:bg-muted/50">
                    <TableCell className="text-sm">
                      {t.timestamp
                        ? format(new Date(t.timestamp), 'dd MMM yyyy HH:mm', { locale: id })
                        : '-'}
                    </TableCell>
                    <TableCell className="text-sm font-medium">{t.skuName}</TableCell>
                    <TableCell className="text-center text-sm">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
                          t.entitas === 'BBB'
                            ? 'bg-amber-100 text-amber-800 border-amber-200'
                            : 'bg-sky-100 text-sky-800 border-sky-200'
                        }`}
                      >
                        {t.entitas}
                      </span>
                    </TableCell>
                    <TableCell className="font-mono text-sm">{t.rackId}</TableCell>
                    <TableCell className="text-right text-sm font-medium text-emerald-600">
                      +{t.qty}
                    </TableCell>
                    <TableCell className="text-center text-sm">{t.expiredDate}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{t.sjNumber || '-'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
