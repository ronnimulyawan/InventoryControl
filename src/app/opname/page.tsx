'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { Suspense } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Loader2, RefreshCw, CheckCircle2, Globe, AlertTriangle, Target, TrendingUp, Search, Download, Calculator } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useEntity } from '@/hooks/useEntity';
import { useNativeApp } from '@/hooks/useNativeApp';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { ENTITY_COLORS } from '@/lib/constants';
import { filterActiveSkus } from '@/lib/warehouse-optimization';
import { useSession } from 'next-auth/react';
import * as XLSX from 'xlsx';
import { downloadWorkbook } from '@/lib/download-xlsx';

type ToleranceStatus = 'Akurat' | 'Toleransi' | 'Selisih';

interface OpnameRow {
  rackId: string;
  skuName: string;
  qtySistem: number;
  qtyFisikSOH: number;
  variance: number;
  selisihRp: number;
  toleranceStatus: ToleranceStatus;
  akurasi: string;
  tanggalOpname: string;
  petugas: string;
  catatan: string;
  unitCost: number;
}

interface HistoryRow {
  rackId: string;
  skuName: string;
  entitas?: string;
  qtySistem: number;
  qtyFisikSOH: number;
  variance: number;
  selisihRp: number;
  toleranceStatus: ToleranceStatus;
  akurasi: string;
  tanggalOpname: string;
  petugas: string;
  catatan: string;
}

function formatRupiah(value: number): string {
  const abs = Math.abs(value);
  const formatted = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(abs);
  return value < 0 ? `-${formatted}` : formatted;
}

function todayJakarta(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** Evaluator aritmetika sederhana (+, −, ×, ÷, tanda kurung) tanpa eval. */
function evaluateMathExpression(input: string): number | null {
  const s = input
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/\s+/g, '');
  if (!s) return null;
  let i = 0;

  const parseExpr = (): number => {
    let value = parseTerm();
    while (i < s.length && (s[i] === '+' || s[i] === '-')) {
      const op = s[i++];
      const rhs = parseTerm();
      value = op === '+' ? value + rhs : value - rhs;
    }
    return value;
  };

  const parseTerm = (): number => {
    let value = parseFactor();
    while (i < s.length && (s[i] === '*' || s[i] === '/')) {
      const op = s[i++];
      const rhs = parseFactor();
      value = op === '*' ? value * rhs : value / rhs;
    }
    return value;
  };

  const parseFactor = (): number => {
    if (s[i] === '+') {
      i++;
      return parseFactor();
    }
    if (s[i] === '-') {
      i++;
      return -parseFactor();
    }
    if (s[i] === '(') {
      i++;
      const value = parseExpr();
      if (s[i] !== ')') throw new Error('kurung tidak seimbang');
      i++;
      return value;
    }
    const start = i;
    while (i < s.length && /[0-9.]/.test(s[i])) i++;
    const raw = s.slice(start, i);
    if (!raw || raw === '.' || (raw.match(/\./g) || []).length > 1) {
      throw new Error('angka tidak valid');
    }
    const n = Number(raw);
    if (!Number.isFinite(n)) throw new Error('angka tidak valid');
    return n;
  };

  try {
    const result = parseExpr();
    if (i !== s.length || !Number.isFinite(result)) return null;
    return Math.round((result + Number.EPSILON) * 1e6) / 1e6;
  } catch {
    return null;
  }
}

function prettyMathExpression(expr: string): string {
  return expr.replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−');
}

function formatCalcNumber(value: number): string {
  return value.toLocaleString('id-ID', { maximumFractionDigits: 6 });
}

const CALC_KEYS: Array<{ label: string; token?: string; action?: 'clear' | 'back' }> = [
  { label: 'C', action: 'clear' },
  { label: '(', token: '(' },
  { label: ')', token: ')' },
  { label: '⌫', action: 'back' },
  { label: '7', token: '7' },
  { label: '8', token: '8' },
  { label: '9', token: '9' },
  { label: '÷', token: '/' },
  { label: '4', token: '4' },
  { label: '5', token: '5' },
  { label: '6', token: '6' },
  { label: '×', token: '*' },
  { label: '1', token: '1' },
  { label: '2', token: '2' },
  { label: '3', token: '3' },
  { label: '−', token: '-' },
  { label: '0', token: '0' },
  { label: '00', token: '00' },
  { label: '.', token: '.' },
  { label: '+', token: '+' },
];

const STATUS_BADGE: Record<ToleranceStatus, string> = {
  Akurat: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  Toleransi: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  Selisih: 'bg-red-500/20 text-red-300 border-red-500/40',
};

function StockOpnamePageContent() {
  const { entity, badge } = useEntity();
  const { data: session } = useSession();
  const isNativeApp = useNativeApp();
  const petugasName =
    (session?.user as any)?.name || session?.user?.email || 'Unknown';
  // Akun SK / Stockkeeper (role operator): hanya input Stok Fisik.
  const role = (session?.user as any)?.role as string | undefined;
  // Tampilan ringkas input SOH: Stockkeeper, Packing & Checker, dan semua
  // pengguna aplikasi Android selain Super Admin (hanya Rak, Nama Barang, SOH).
  const isSK =
    role === 'operator' ||
    role === 'packing-checker' ||
    (isNativeApp && role !== 'super-admin');

  const [data, setData] = useState<OpnameRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const inFlightRef = useRef<Record<string, boolean>>({});
  const pendingRef = useRef<Record<string, number>>({});
  const lastSavedRef = useRef<Record<string, number>>({});
  const saveTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const sohInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [calcTarget, setCalcTarget] = useState<OpnameRow | null>(null);
  const [calcExpr, setCalcExpr] = useState('');
  const [tab, setTab] = useState<'priority' | 'all'>('priority');
  const [search, setSearch] = useState('');
  const [histFrom, setHistFrom] = useState(() => todayJakarta());
  const [histTo, setHistTo] = useState(() => todayJakarta());
  const [histRows, setHistRows] = useState<HistoryRow[]>([]);
  const [histLoading, setHistLoading] = useState(false);

  const entityLabel = entity === 'ALL' ? 'Semua Entitas' : entity;

  async function loadData(silent = false) {
    if (!silent) setLoading(true);
    try {
      const ent = entity === 'ALL' ? '' : entity;
      const [res, catalogRes] = await Promise.all([
        fetch(`/api/stock-opname?action=list${ent ? `&ent=${ent}` : ''}`, { cache: 'no-store' }),
        fetch('/api/sku?action=list', { cache: 'no-store' }),
      ]);
      if (res.ok) {
        const rows: OpnameRow[] = await res.json();

        // Cross-reference with the catalog's activeFlag so inactive/archived
        // SKUs never appear in the opname work list. Missing flag = active.
        const catalogEntries = catalogRes.ok ? await catalogRes.json() : [];
        const activeNames = new Set(
          filterActiveSkus(catalogEntries)
            .map((c: any) => c.namaBarang?.toLowerCase())
            .filter(Boolean)
        );
        const activeRows =
          activeNames.size === 0
            ? rows
            : rows.filter((r) => activeNames.has(r.skuName.toLowerCase()));

        setData(activeRows);
        setRefreshVersion((v) => v + 1);
      }
    } catch (e) {
      console.error('Failed to load', e);
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [entity]);

  // Bersihkan timer auto-save saat komponen ditutup.
  useEffect(() => {
    const timers = saveTimers.current;
    return () => { Object.values(timers).forEach((t) => clearTimeout(t)); };
  }, []);

  async function loadHistory(silent = false) {
    if (!silent) setHistLoading(true);
    try {
      const res = await fetch(
        `/api/stock-opname?action=history&from=${histFrom}&to=${histTo}&ent=${entity}`,
        { cache: 'no-store' }
      );
      if (res.ok) setHistRows(await res.json());
    } catch (e) {
      console.error('Failed to load opname history', e);
      if (!silent) setHistRows([]);
    } finally {
      if (!silent) setHistLoading(false);
    }
  }

  useEffect(() => { loadHistory(); }, [entity]);

  // Sinkron realtime Stock Opname. Ditunda bila pengguna sedang mengetik /
  // menyimpan SOH agar input tidak terganggu; dicoba lagi pada polling berikutnya.
  useRealtimeSync(async () => {
    const active = typeof document !== 'undefined'
      ? (document.activeElement as HTMLElement | null)
      : null;
    const tag = active?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return false;
    if (Object.keys(saveTimers.current).length > 0) return false;
    if (Object.keys(pendingRef.current).length > 0) return false;
    if (Object.values(inFlightRef.current).some(Boolean)) return false;
    if (calcTarget !== null) return false;
    await loadData(true);
    if (!isSK) await loadHistory(true);
  }, { intervalMs: 2500 });

  function handleExportHistory() {
    if (histRows.length === 0) return;
    try {
    const exportData = histRows.map((r, i) => ({
      No: i + 1,
      Tanggal: r.tanggalOpname,
      Rak: r.rackId,
      'Nama Barang': r.skuName,
      Entitas: r.entitas || '',
      'Stok Sistem': r.qtySistem,
      'Stok Fisik (SOH)': r.qtyFisikSOH,
      Variance: r.variance,
      'Selisih (Rp)': r.selisihRp,
      Akurasi: r.akurasi,
      Status: r.toleranceStatus,
      Petugas: r.petugas,
      Catatan: r.catatan,
    }));
    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Riwayat Opname');
    const suffix = histFrom === histTo ? histFrom : `${histFrom}_sd_${histTo}`;
    downloadWorkbook(wb, `StockOpname-${suffix}.xlsx`);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : 'Gagal mengunduh riwayat opname');
    }
  }

  // Perbarui baris secara lokal setelah server sukses — tanpa reload daftar
  // dan tanpa spinner, jadi tampilan terasa instan.
  function applyLocalSaved(rackId: string, skuName: string, soh: number) {
    setData((prev) =>
      prev.map((row) => {
        if (row.rackId !== rackId || row.skuName !== skuName) return row;
        const variance = soh - row.qtySistem;
        const selisihRp = variance * (row.unitCost || 0);
        const akurasiPct =
          row.qtySistem > 0 ? (soh / row.qtySistem) * 100 : soh === 0 ? 100 : 0;
        const absVariance = Math.abs(variance);
        const accuracyDiff = Math.abs(100 - akurasiPct);
        const toleranceStatus: ToleranceStatus =
          absVariance === 0
            ? 'Akurat'
            : absVariance <= 1 || accuracyDiff <= 1.0
              ? 'Toleransi'
              : 'Selisih';
        return {
          ...row,
          qtyFisikSOH: soh,
          variance,
          selisihRp,
          akurasi: `${akurasiPct.toFixed(2)}%`,
          toleranceStatus,
          tanggalOpname: todayJakarta(),
          petugas: petugasName,
          catatan: 'Cycle count harian',
        };
      })
    );
  }

  async function handleSave(rackId: string, skuName: string, soh: number) {
    if (!Number.isFinite(soh) || soh < 0) return;
    const key = `${rackId}-${skuName}`;
    pendingRef.current[key] = soh;
    if (inFlightRef.current[key]) return;
    inFlightRef.current[key] = true;
    try {
      while (pendingRef.current[key] !== undefined) {
        const target = pendingRef.current[key];
        delete pendingRef.current[key];
        if (lastSavedRef.current[key] === target) continue;
        setSaveError(null);
        try {
          const res = await fetch('/api/stock-opname', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              rackId,
              skuName,
              qtyFisikSOH: target,
              petugas: petugasName,
              catatan: 'Cycle count harian',
            }),
          });
          if (res.ok) {
            lastSavedRef.current[key] = target;
            applyLocalSaved(rackId, skuName, target);
            setMessage(`Rak ${rackId} (${skuName}) tersimpan otomatis.`);
          } else {
            const err = await res.json().catch(() => null);
            setSaveError(err?.error || `Gagal menyimpan Rak ${rackId} (${skuName}).`);
          }
        } catch (e) {
          setSaveError(e instanceof Error ? e.message : 'Gagal menyimpan stok fisik');
        }
        // Bila pengguna mengetik lagi saat request berjalan, ulangi dengan
        // nilai terbaru tanpa menunggu timer baru.
      }
    } finally {
      inFlightRef.current[key] = false;
    }
  }

  function scheduleAutoSave(rackId: string, skuName: string, rawValue: string) {
    const key = `${rackId}-${skuName}`;
    if (saveTimers.current[key]) clearTimeout(saveTimers.current[key]);
    const raw = rawValue.trim();
    if (raw === '') return;
    // Debounce pendek: simpan hampir instan setelah berhenti mengetik.
    saveTimers.current[key] = setTimeout(() => {
      delete saveTimers.current[key];
      const soh = parseFloat(raw);
      if (Number.isFinite(soh) && soh >= 0) handleSave(rackId, skuName, soh);
    }, 150);
  }

  function flushAutoSave(rackId: string, skuName: string, rawValue: string) {
    const key = `${rackId}-${skuName}`;
    if (saveTimers.current[key]) {
      clearTimeout(saveTimers.current[key]);
      delete saveTimers.current[key];
    }
    const raw = rawValue.trim();
    if (raw === '') return;
    const soh = parseFloat(raw);
    if (Number.isFinite(soh) && soh >= 0) handleSave(rackId, skuName, soh);
  }

  async function handleSync() {
    setLoading(true);
    try {
      await fetch('/api/stock-opname?action=sync');
      setMessage('Sinkronisasi berhasil.');
      loadData();
    } catch (e) {
      alert('Gagal sinkronisasi');
    } finally {
      setLoading(false);
    }
  }

  const calcResult = useMemo(() => evaluateMathExpression(calcExpr), [calcExpr]);

  function appendCalcToken(token: string) {
    setCalcExpr((prev) => {
      if (/^[+\-*/]$/.test(token)) {
        if (!prev) return token === '-' ? '-' : '';
        const last = prev.slice(-1);
        if (/[+\-*/]/.test(last)) return prev.slice(0, -1) + token;
        if (last === '(') return token === '-' ? prev + token : prev;
        return prev + token;
      }
      if (token === '(' || token === ')') return prev + token;
      if (token === '.') {
        const current = (prev.match(/[0-9.]*$/) || [''])[0];
        if (current.includes('.')) return prev;
        if (current === '') return prev + '0.';
        return prev + '.';
      }
      if (/^\d+$/.test(token)) {
        const current = (prev.match(/[0-9.]*$/) || [''])[0];
        if (current === '0') return prev.slice(0, -1) + token;
        return prev + token;
      }
      return prev;
    });
  }

  function backspaceCalc() {
    setCalcExpr((prev) => prev.slice(0, -1));
  }

  function handleApplyCalc() {
    if (!calcTarget || calcResult === null || calcResult < 0) return;
    const { rackId, skuName } = calcTarget;
    const key = `${rackId}-${skuName}`;
    if (saveTimers.current[key]) {
      clearTimeout(saveTimers.current[key]);
      delete saveTimers.current[key];
    }
    const soh = calcResult;
    const el = sohInputRefs.current[key];
    if (el) el.value = String(soh);
    setCalcTarget(null);
    setCalcExpr('');
    applyLocalSaved(rackId, skuName, soh);
    void handleSave(rackId, skuName, soh);
  }

  // Input keyboard fisik saat dialog kalkulator terbuka.
  useEffect(() => {
    if (!calcTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key) || e.key === '.' || e.key === '(' || e.key === ')') {
        e.preventDefault();
        appendCalcToken(e.key);
        return;
      }
      if (['+', '-', '*', '/'].includes(e.key)) {
        e.preventDefault();
        appendCalcToken(e.key);
        return;
      }
      if (e.key === 'x' || e.key === 'X') {
        e.preventDefault();
        appendCalcToken('*');
        return;
      }
      if (e.key === ':') {
        e.preventDefault();
        appendCalcToken('/');
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        backspaceCalc();
        return;
      }
      if (e.key === 'Delete' || e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        setCalcExpr('');
        return;
      }
      if (e.key === 'Escape') {
        setCalcTarget(null);
        setCalcExpr('');
        return;
      }
      if (e.key === 'Enter') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'BUTTON') return;
        e.preventDefault();
        handleApplyCalc();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calcTarget, calcExpr, calcResult]);

  // ---- Summary metrics -----------------------------------------------------
  const metrics = useMemo(() => {
    const counted = data.length;
    const accurate = data.filter((d) => d.toleranceStatus === 'Akurat').length;
    const toleransi = data.filter((d) => d.toleranceStatus === 'Toleransi').length;
    const selisih = data.filter((d) => d.toleranceStatus === 'Selisih').length;
    const totalSelisihRp = data.reduce((sum, d) => sum + (d.selisihRp || 0), 0);

    // Weighted accuracy: average of per-row accuracy values (already % strings)
    const avgAccuracy =
      counted > 0
        ? data.reduce((sum, d) => sum + (parseFloat(d.akurasi) || 0), 0) / counted
        : 100;

    return { counted, accurate, toleransi, selisih, totalSelisihRp, avgAccuracy };
  }, [data]);

  // ---- Priority queue ------------------------------------------------------
  // Ranking: high absolute Rupiah variance first, then high unit value,
  // then large unit variance, then general rotation (lowest accuracy first).
  const priorityQueue = useMemo(() => {
    const priorityScore = (row: OpnameRow) => {
      const absRp = Math.abs(row.selisihRp || 0);
      const absVar = Math.abs(row.variance || 0);
      const rpWeight = absRp; // dominant driver
      const valueWeight = (row.unitCost || 0) * 0.05;
      const varWeight = absVar * 100;
      const statusBoost =
        row.toleranceStatus === 'Selisih' ? 1e9 : row.toleranceStatus === 'Toleransi' ? 1e6 : 0;
      return statusBoost + rpWeight + valueWeight + varWeight;
    };

    return [...data]
      .sort((a, b) => priorityScore(b) - priorityScore(a))
      .slice(0, 20);
  }, [data]);

  const effectiveTab = isSK ? 'all' : tab;
  const displayed = useMemo(() => {
    if (effectiveTab === 'priority') return priorityQueue;
    const term = search.trim().toLowerCase();
    const base = term
      ? data.filter(
          (d) =>
            d.skuName.toLowerCase().includes(term) ||
            d.rackId.toLowerCase().includes(term)
        )
      : data;
    return base;
  }, [effectiveTab, priorityQueue, data, search]);

  return (
    <div className="p-6 space-y-6 max-w-[1600px] mx-auto">
      <div className="flex justify-between items-center flex-wrap gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Stock Opname (Cycle Count)</h1>
        </div>
        <div className="flex items-center gap-2">
          {!isSK && (
            <div className="flex gap-2">
              <Button variant="outline" onClick={handleSync} disabled={loading}>
                <RefreshCw className="mr-2 h-4 w-4" /> Sinkron Sistem
              </Button>
            </div>
          )}
          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${badge.badge}`}>
            <Globe className="h-3 w-3 mr-1" /> {entityLabel}
          </span>
        </div>
      </div>

      {message && (
        <div className="flex items-center gap-2 p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-sm">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          <span>{message}</span>
        </div>
      )}
      {saveError && (
        <div className="flex items-center gap-2 p-3 bg-destructive/10 border border-destructive/30 text-destructive rounded-lg text-sm">
          <AlertTriangle className="h-4 w-4" />
          <span>{saveError}</span>
        </div>
      )}

      {/* Summary cards */}
      {!isSK && (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total SKU Dihitung</CardTitle>
            <Target className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{metrics.counted.toLocaleString()}</div>
            <p className="text-xs text-muted-foreground mt-1">
              {metrics.accurate} akurat · {metrics.toleransi} toleransi · {metrics.selisih} selisih
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Tingkat Akurasi (Overall)</CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-bold ${metrics.avgAccuracy >= 99 ? 'text-emerald-400' : metrics.avgAccuracy >= 95 ? 'text-amber-400' : 'text-red-400'}`}>
              {metrics.avgAccuracy.toFixed(2)}%
            </div>
            <p className="text-xs text-muted-foreground mt-1">Rata-rata akurasi per baris</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Selisih Rupiah</CardTitle>
            <AlertTriangle className={`h-4 w-4 ${metrics.totalSelisihRp !== 0 ? 'text-red-400' : 'text-emerald-400'}`} />
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-bold ${metrics.totalSelisihRp < 0 ? 'text-red-400' : metrics.totalSelisihRp > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
              {formatRupiah(metrics.totalSelisihRp)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">Nilai bersih variance</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Item Perlu Investigasi</CardTitle>
            <AlertTriangle className={`h-4 w-4 ${metrics.selisih > 0 ? 'text-red-400' : 'text-emerald-400'}`} />
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-bold ${metrics.selisih > 0 ? 'text-red-400' : 'text-emerald-400'}`}>
              {metrics.selisih.toLocaleString()}
            </div>
            <p className="text-xs text-muted-foreground mt-1">Melebihi toleransi (&gt;1 unit / 1%)</p>
          </CardContent>
        </Card>
      </div>
      )}

      <Card className={ENTITY_COLORS[entity].bg}>
        <CardHeader>
          <div className="flex items-center justify-between flex-wrap gap-3">
            <CardTitle>{effectiveTab === 'priority' ? 'Prioritas Hari Ini' : 'Semua SKU'}</CardTitle>
            <div className="flex items-center gap-2">
              {(isSK || tab === 'all') && (
                <div className="relative">
                  <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Cari SKU / Rak..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-8 w-56"
                  />
                </div>
              )}
              {!isSK && (
                <div className="inline-flex rounded-lg border border-border p-1">
                  <button
                    onClick={() => setTab('priority')}
                    className={`px-3 py-1 text-sm rounded-md transition-colors ${tab === 'priority' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                  >
                    Prioritas Hari Ini
                  </button>
                  <button
                    onClick={() => setTab('all')}
                    className={`px-3 py-1 text-sm rounded-md transition-colors ${tab === 'all' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                  >
                    Semua SKU
                  </button>
                </div>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 gap-2">
              <Loader2 className="animate-spin h-6 w-6 text-primary" />
              <p className="text-sm text-muted-foreground">Memuat data Stock Opname...</p>
            </div>
          ) : displayed.length === 0 ? (
            <div className="text-center py-12 text-sm text-muted-foreground">
              Belum ada data opname untuk entitas ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Rak</TableHead>
                    <TableHead>Nama Barang</TableHead>
                    {!isSK && (
                      <>
                        <TableHead className="text-right">Harga Satuan</TableHead>
                        <TableHead className="text-right">Stok Sistem</TableHead>
                      </>
                    )}
                    <TableHead className="text-right">Stok Fisik (SOH)</TableHead>
                    {!isSK && (
                      <>
                        <TableHead className="text-right">Variance</TableHead>
                        <TableHead className="text-right">Selisih Rp</TableHead>
                        <TableHead className="text-right">Akurasi</TableHead>
                        <TableHead>Status</TableHead>
                      </>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {displayed.map((row) => (
                    <TableRow key={`${row.rackId}-${row.skuName}`}>
                      <TableCell className="font-medium">{row.rackId}</TableCell>
                      <TableCell>{row.skuName}</TableCell>
                      {!isSK && (
                        <>
                          <TableCell className="text-right text-muted-foreground">
                            {formatRupiah(row.unitCost || 0)}
                          </TableCell>
                          <TableCell className="text-right">{row.qtySistem.toLocaleString()}</TableCell>
                        </>
                      )}
                      <TableCell>
                        <div className="flex items-center justify-end gap-1.5">
                          <Input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            ref={(el) => {
                              const inputKey = `${row.rackId}-${row.skuName}`;
                              if (el) sohInputRefs.current[inputKey] = el;
                              else delete sohInputRefs.current[inputKey];
                            }}
                            key={`${row.rackId}-${row.skuName}-${refreshVersion}`}
                            defaultValue={row.qtyFisikSOH}
                            className="w-24 sm:w-28 text-right"
                            placeholder="0"
                            onChange={(e) => scheduleAutoSave(row.rackId, row.skuName, e.target.value)}
                            onFocus={(e) => {
                              // Jangan biarkan angka 0 bawaan mengganggu saat mulai mengetik.
                              const el = e.currentTarget;
                              if (el.value === '0') el.value = '';
                              else el.select();
                            }}
                            onBlur={(e) => {
                              const el = e.currentTarget;
                              if (el.value.trim() === '') {
                                el.value = String(row.qtyFisikSOH ?? 0);
                                return;
                              }
                              flushAutoSave(row.rackId, row.skuName, el.value);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') e.currentTarget.blur();
                            }}
                          />
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            className="h-9 w-9 shrink-0"
                            title="Buka kalkulator"
                            aria-label={`Buka kalkulator untuk ${row.skuName}`}
                            onClick={() => {
                              setCalcTarget(row);
                              setCalcExpr('');
                            }}
                          >
                            <Calculator className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                      {!isSK && (
                        <>
                          <TableCell className={`text-right font-semibold ${row.variance !== 0 ? 'text-destructive' : 'text-emerald-600'}`}>
                            {row.variance > 0 ? `+${row.variance.toLocaleString()}` : row.variance.toLocaleString()}
                          </TableCell>
                          <TableCell className={`text-right font-semibold ${row.selisihRp < 0 ? 'text-red-400' : row.selisihRp > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                            {formatRupiah(row.selisihRp || 0)}
                          </TableCell>
                          <TableCell className="text-right font-semibold">{row.akurasi}</TableCell>
                          <TableCell>
                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${STATUS_BADGE[row.toleranceStatus] || STATUS_BADGE.Akurat}`}>
                              {row.toleranceStatus}
                            </span>
                          </TableCell>
                        </>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Riwayat per tanggal: cari & unduh */}
      {!isSK && (
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between flex-wrap gap-3">
            <CardTitle>Riwayat Stock Opname per Tanggal</CardTitle>
            <div className="flex items-center gap-2 flex-wrap">
              <Input
                type="date"
                value={histFrom}
                onChange={(e) => setHistFrom(e.target.value)}
                className="w-40"
                aria-label="Dari tanggal"
              />
              <span className="text-sm text-muted-foreground">s.d.</span>
              <Input
                type="date"
                value={histTo}
                onChange={(e) => setHistTo(e.target.value)}
                className="w-40"
                aria-label="Sampai tanggal"
              />
              <Button variant="outline" size="sm" onClick={() => loadHistory()} disabled={histLoading}>
                {histLoading ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Search className="mr-2 h-4 w-4" />
                )}
                Cari
              </Button>
              <Button data-file-action size="sm" onClick={handleExportHistory} disabled={histRows.length === 0}>
                <Download className="mr-2 h-4 w-4" /> Download Excel
              </Button>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            Hitungan fisik tersimpan per tanggal dan tetap bisa dicari/diunduh meskipun SOH hari
            berjalan sudah ter-reset. Menampilkan {histRows.length} baris.
          </p>
        </CardHeader>
        <CardContent>
          {histLoading ? (
            <div className="flex flex-col items-center justify-center py-10 gap-2">
              <Loader2 className="animate-spin h-6 w-6 text-primary" />
              <p className="text-sm text-muted-foreground">Memuat riwayat...</p>
            </div>
          ) : histRows.length === 0 ? (
            <div className="text-center py-10 text-sm text-muted-foreground">
              Tidak ada riwayat opname pada rentang tanggal ini.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tanggal</TableHead>
                    <TableHead>Rak</TableHead>
                    <TableHead>Nama Barang</TableHead>
                    <TableHead>Entitas</TableHead>
                    <TableHead className="text-right">Stok Sistem</TableHead>
                    <TableHead className="text-right">Stok Fisik (SOH)</TableHead>
                    <TableHead className="text-right">Variance</TableHead>
                    <TableHead className="text-right">Selisih Rp</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Petugas</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {histRows.map((row, i) => (
                    <TableRow key={`${row.tanggalOpname}-${row.rackId}-${row.skuName}-${i}`}>
                      <TableCell className="whitespace-nowrap">{row.tanggalOpname}</TableCell>
                      <TableCell className="font-medium">{row.rackId}</TableCell>
                      <TableCell>{row.skuName}</TableCell>
                      <TableCell>{row.entitas || '-'}</TableCell>
                      <TableCell className="text-right">{row.qtySistem.toLocaleString()}</TableCell>
                      <TableCell className="text-right">{row.qtyFisikSOH.toLocaleString()}</TableCell>
                      <TableCell className={`text-right font-semibold ${row.variance !== 0 ? 'text-destructive' : 'text-emerald-600'}`}>
                        {row.variance > 0 ? `+${row.variance.toLocaleString()}` : row.variance.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right">{formatRupiah(row.selisihRp || 0)}</TableCell>
                      <TableCell>
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${STATUS_BADGE[row.toleranceStatus] || STATUS_BADGE.Akurat}`}>
                          {row.toleranceStatus}
                        </span>
                      </TableCell>
                      <TableCell>{row.petugas || '-'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      )}

      {/* Kalkulator Stok Fisik */}
      <Dialog
        open={calcTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setCalcTarget(null);
            setCalcExpr('');
          }
        }}
      >
        <DialogContent className="sm:max-w-[360px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Calculator className="h-5 w-5 text-primary" /> Kalkulator Stok Fisik
            </DialogTitle>
            <DialogDescription>
              Hitung lalu masukkan hasilnya ke kolom Stok Fisik (SOH).
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-xl border border-border bg-muted/40 p-3 text-right">
            <p className="min-h-5 truncate text-xs text-muted-foreground">
              {calcExpr ? prettyMathExpression(calcExpr) : 'Ketik atau tekan angka…'}
            </p>
            <p className="mt-1 font-mono text-3xl font-bold leading-tight break-all">
              {calcResult !== null
                ? formatCalcNumber(calcResult)
                : calcExpr
                  ? '—'
                  : '0'}
            </p>
          </div>

          <div className="grid grid-cols-4 gap-2">
            {CALC_KEYS.map((key) => (
              <Button
                key={key.label}
                type="button"
                variant={
                  key.action === 'clear' || key.action === 'back'
                    ? 'secondary'
                    : ['+', '-', '*', '/'].includes(key.token || '')
                      ? 'default'
                      : 'outline'
                }
                className="h-11 text-base font-semibold"
                onClick={() => {
                  if (key.action === 'clear') setCalcExpr('');
                  else if (key.action === 'back') backspaceCalc();
                  else if (key.token) appendCalcToken(key.token);
                }}
              >
                {key.label}
              </Button>
            ))}
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setCalcTarget(null);
                setCalcExpr('');
              }}
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={handleApplyCalc}
              disabled={calcResult === null || calcResult < 0}
              className="gap-2"
            >
              <CheckCircle2 className="h-4 w-4" />
              {calcResult !== null && calcResult >= 0
                ? `Masukkan Hasil (${formatCalcNumber(calcResult)})`
                : 'Masukkan Hasil'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function StockOpnamePage() {
  return (
    <Suspense fallback={<div className="p-6"><div className="container mx-auto"><p className="text-muted-foreground">Memuat Stock Opname…</p></div></div>}>
      <StockOpnamePageContent />
    </Suspense>
  );
}
