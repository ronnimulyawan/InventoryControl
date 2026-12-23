'use client';

import { useState, useCallback, useRef, useEffect, Fragment } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Loader2,
  FileText,
  Upload,
  Download,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  Printer,
  X,
  Globe,
  BadgeCheck,
  AlertCircle,
  RefreshCw,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import { ENTITY_COLORS, PT_PATTERNS } from '@/lib/constants';
import { useEntity } from '@/hooks/useEntity';
import { useNativeApp } from '@/hooks/useNativeApp';
import { useSearchParams } from 'next/navigation';
import { redirectToLoginIfUnauthorized } from '@/lib/client-auth';
import { useSession } from 'next-auth/react';
import { filterActiveSkus } from '@/lib/warehouse-optimization';
import { downloadFromEndpoint } from '@/lib/download';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { Suspense } from 'react';

pdfjsLib.GlobalWorkerOptions.workerSrc = `/pdf.worker.min.mjs`;

interface ParsedLine {
  index: number;
  skuName: string;
  qtyOrdered: number;
  matched: boolean;
  matchConfidence: number;
  matchedSkuId?: string;
  suggestion?: string;
}

interface AllocationResult {
  rackId: string;
  skuName: string;
  qtyAllocated: number;
  expiredDate: string;
  expiredLabel: string;
  daysToExpiry: number;
  fefoStatus: string;
  zone: string;
  sequence: number;
}

interface ConfirmedResult {
  pickingListNo: string;
  roNumber: string;
  customer: string;
  branch: string;
  cluster?: string;
  outletNama?: string;
  roDate: string;
  ledgerEntries: number;
  allocations: AllocationResult[];
  doNumber?: string;
}

interface Toast {
  id: string;
  type: 'success' | 'error';
  message: string;
}

export default function OutboundPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background px-4 py-6"><div className="container mx-auto"><p className="text-muted-foreground">Memuat form outbound…</p></div></div>}>
      <OutboundPageContent />
    </Suspense>
  );
}

function OutboundPageContent() {
  const router = useRouter();
  const { data: session } = useSession();
  const isNativeApp = useNativeApp();
  const role = (session?.user as any)?.role as string | undefined;
  const isStockkeeper = role === 'operator' || role === 'packing-checker';
  const { entity, setEntity, badge, options } = useEntity();
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [parsedLines, setParsedLines] = useState<ParsedLine[]>([]);
  const [parsing, setParsing] = useState(false);
  const [allocating, setAllocating] = useState(false);
  const [allocations, setAllocations] = useState<AllocationResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [entityModalOpen, setEntityModalOpen] = useState(false);
  const [detectedEntity, setDetectedEntity] = useState<'BBB' | 'BBT' | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // RO confirmation dialog state
  const [roDialogOpen, setRoDialogOpen] = useState(false);
  const [roNumber, setRoNumber] = useState('');
  const [roCustomer, setRoCustomer] = useState('');
  const [roBranch, setRoBranch] = useState('');
  const [roCluster, setRoCluster] = useState('');
  const [roDate, setRoDate] = useState(new Date().toISOString().slice(0, 10));
  const [roError, setRoError] = useState<string | null>(null);

  // Confirmed picking list state
  const [confirmed, setConfirmed] = useState<ConfirmedResult | null>(null);
  const [exportLoading, setExportLoading] = useState(false);

  // DO dari Request Order (?do=...) + checklist picker
  const searchParams = useSearchParams();
  const [doContext, setDoContext] = useState('');
  const [checklist, setChecklist] = useState<any>(null);
  const [checkLoading, setCheckLoading] = useState(false);
  const [packingBusy, setPackingBusy] = useState(false);
  const [packingDone, setPackingDone] = useState<string | null>(null);
  const [pickingLoadInput, setPickingLoadInput] = useState('');
  const [autoAllocate, setAutoAllocate] = useState(false);
  const [reviewChecked, setReviewChecked] = useState<Set<number>>(new Set());

  // Toast notifications
  const addToast = (type: 'success' | 'error', message: string) => {
    const id = Date.now().toString();
    setToasts(prev => [...prev, { id, type, message }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 5000);
  };

  // Remove toast
  const removeToast = (id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  // Daftar picking list untuk akun Stockkeeper (tanpa upload rekap PDF).
  const [operatorLists, setOperatorLists] = useState<any[]>([]);
  const [operatorLoading, setOperatorLoading] = useState(false);
  const [operatorRefreshKey, setOperatorRefreshKey] = useState(0);
  const [expandedPl, setExpandedPl] = useState<string | null>(null);
  useEffect(() => {
    if (!isStockkeeper) return;
    let cancelled = false;
    setOperatorLoading(true);
    const ent = entity === 'ALL' ? 'ALL' : entity;
    fetch(`/api/outbound/history?ent=${encodeURIComponent(ent)}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Gagal memuat picking list'))))
      .then((json) => {
        if (!cancelled) setOperatorLists(json.transactions || []);
      })
      .catch(() => {
        if (!cancelled) setOperatorLists([]);
      })
      .finally(() => {
        if (!cancelled) setOperatorLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isStockkeeper, entity, operatorRefreshKey]);

  // Sinkron realtime daftar picking & checklist yang sedang terbuka.
  useRealtimeSync(async () => {
    if (isStockkeeper) setOperatorRefreshKey((k) => k + 1);
    if (checklist?.pickingListNo && !checkLoading && !packingBusy) {
      await loadChecklist(checklist.pickingListNo, true);
    }
  }, { intervalMs: 2500 });

  function openChecklistFor(pickingListNo: string) {
    setPickingLoadInput(pickingListNo);
    loadChecklist(pickingListNo);
    setTimeout(() => {
      document.getElementById('operator-checklist')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 350);
  }

  // Prefill dari Request Order (?do=DO-...) + muat checklist awal (?picking=PL-...)
  useEffect(() => {
    const pickingParam = searchParams.get('picking');
    if (pickingParam) {
      setPickingLoadInput(pickingParam);
      loadChecklist(pickingParam);
    }
    const doNum = searchParams.get('do');
    if (!doNum) return;
    (async () => {
      try {
        const res = await fetch(`/api/order-outlet/orders/${encodeURIComponent(doNum)}`);
        if (!res.ok) {
          setError('DO tidak ditemukan atau tidak dapat dimuat.');
          return;
        }
        const d = await res.json();
        setDoContext(d.doNumber);
        if (d.entitas === 'BBB' || d.entitas === 'BBT') {
          setEntity(d.entitas);
          setDetectedEntity(d.entitas);
        }
        setRoNumber(d.doNumber);
        setRoCustomer(d.outletNama || '');
        setRoBranch(d.outletNama || '');
        setParsedLines(
          (d.items || []).map((it: any, i: number) => ({
            index: i,
            skuName: it.skuName,
            qtyOrdered: it.qtyOrder,
            matched: true,
            matchConfidence: it.skuId ? 100 : 80,
            matchedSkuId: it.skuId || undefined,
            suggestion: it.skuName,
          }))
        );
        setSuccess(`DO ${d.doNumber} untuk ${d.outletNama} dimuat — alokasi FEFO berjalan otomatis, lalu klik Konfirmasi.`);
        setAutoAllocate(true);
      } catch {
        setError('Gagal memuat DO untuk picking.');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadChecklist(pickingListNo: string, silent = false) {
    if (!pickingListNo.trim()) return;
    if (!silent) setCheckLoading(true);
    try {
      const res = await fetch(
        `/api/outbound/picking/${encodeURIComponent(pickingListNo.trim())}/check`,
        { cache: 'no-store' }
      );
      if (redirectToLoginIfUnauthorized(res)) return;
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal memuat checklist picking');
      setChecklist(data);
      if (!silent) setPackingDone(null);
    } catch (e: any) {
      if (!silent) setError(e.message || 'Gagal memuat checklist picking');
    } finally {
      if (!silent) setCheckLoading(false);
    }
  }

  async function toggleCheck(itemId: string, picked: boolean) {
    if (!checklist) return;
    try {
      const res = await fetch(
        `/api/outbound/picking/${encodeURIComponent(checklist.pickingListNo)}/check`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ itemId, picked }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan centang');
      setChecklist(data);
    } catch (e: any) {
      setError(e.message || 'Gagal menyimpan centang');
    }
  }

  async function handleGeneratePacking() {
    if (!checklist) return;
    const pickedCount = checklist.items.filter((i: any) => i.picked).length;
    if (pickedCount === 0) {
      setError('Centang dulu item yang sudah berhasil disiapkan.');
      return;
    }
    if (
      pickedCount < checklist.items.length &&
      !window.confirm(
        `${pickedCount} dari ${checklist.items.length} item dicentang. Item yang belum dicentang TIDAK masuk packing list. Lanjutkan generate?`
      )
    ) {
      return;
    }
    setPackingBusy(true);
    try {
      const res = await fetch('/api/packing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pickingListNo: checklist.pickingListNo }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal generate packing list');
      setPackingDone(data.packingNumber);
      setSuccess(`Packing List ${data.packingNumber} berhasil dibuat. Membuka halaman Packing List...`);
      loadChecklist(checklist.pickingListNo);
      setTimeout(() => router.push('/outbound/packing'), 1200);
    } catch (e: any) {
      setError(e.message || 'Gagal generate packing list');
    } finally {
      setPackingBusy(false);
    }
  }

  // Entity detection from PDF text
  function detectEntityFromPdf(text: string): 'BBB' | 'BBT' | null {
    const upperText = text.toUpperCase();
    
    // Check BBB patterns
    for (const pattern of PT_PATTERNS.BBB) {
      if (upperText.includes(pattern)) {
        return 'BBB';
      }
    }
    
    // Check BBT patterns
    for (const pattern of PT_PATTERNS.BBT) {
      if (upperText.includes(pattern)) {
        return 'BBT';
      }
    }
    
    return null;
  }

  // Handle entity selection from modal
  const handleEntitySelect = (ent: 'BBB' | 'BBT') => {
    setEntity(ent);
    setEntityModalOpen(false);
    setDetectedEntity(ent);
    addToast('success', `Entitas diatur ke: ${ent}`);
  };

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl+Enter to confirm allocation
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (allocations.length > 0 && !confirmed && allocations.length > 0) {
          e.preventDefault();
          openConfirmDialog();
        }
        if (confirmed) {
          e.preventDefault();
          handleExportExcel();
        }
      }
      // Escape to close dialog
      if (e.key === 'Escape') {
        setRoDialogOpen(false);
        setEntityModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [allocations, confirmed]);

  // Parse quantity string with Indonesian formatting support
  function parseQty(raw: string): number {
    if (!raw) return NaN;
    const s = raw.trim();
    if (s.includes('.') && s.includes(',')) {
      return parseFloat(s.replace(/\./g, '').replace(',', '.'));
    }
    if (s.includes(',')) {
      return parseFloat(s.replace(',', '.'));
    }
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
      return parseFloat(s.replace(/\./g, ''));
    }
    return parseFloat(s);
  }

  // Fuzzy match SKU name against catalog
  function fuzzyMatch(skuName: string, catalog: any[]) {
    const cleanInput = skuName.toLowerCase().replace(/[^a-z0-9]/g, '');
    let best = { sku: null as any, score: 0 };
    
    for (const cat of catalog) {
      const cleanCat = cat.namaBarang.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (cleanCat.includes(cleanInput) || cleanInput.includes(cleanCat)) {
        const score = cleanCat.length / Math.max(cleanInput.length, cleanCat.length);
        if (score > best.score) best = { sku: cat, score };
      }
    }
    return best;
  }

  function cleanPdfValue(v: string): string {
    return v.replace(/\s+/g, ' ').replace(/^[\s:：\-=|]+|[\s|]+$/g, '').trim();
  }

  // Ambil nama cluster dari header PDF Accurate (mis. "BBT TRAGA 2").
  function extractClusterFromPdf(cells: string[], fullText: string): string {
    const headerCells = cells.slice(0, 60).join(' | ');
    const sources = [headerCells, fullText.slice(0, 2500)];
    for (const text of sources) {
      const m = text.match(
        /(?:cluster|klaster)[\s|:：=\-]*([A-Za-z0-9][A-Za-z0-9 ._\/&-]{2,45})/i
      );
      if (m) {
        const val = cleanPdfValue(m[1]).split(/\s*\|\s*/)[0].trim();
        if (val && !/^(bbt|bbb)$/i.test(val)) return val.toUpperCase();
      }
    }
    for (const text of sources) {
      const m = text.match(/\b(BBT|BBB)\s+(TRAGA(?:\s*\d+){0,2})\b/i);
      if (m) {
        return `${m[1].toUpperCase()} ${m[2].toUpperCase().replace(/\s+/g, ' ').trim()}`;
      }
    }
    for (const cell of cells.slice(0, 60)) {
      const c = cleanPdfValue(cell);
      if (!c || c.length > 55) continue;
      const m = c.match(
        /^(?:cluster\s*[:：]?\s*)?((?:BBT|BBB)\s+[A-Z][A-Z0-9]*(?:\s+[A-Z0-9]+){0,3})$/i
      );
      if (m) {
        const val = m[1].toUpperCase().replace(/\s+/g, ' ');
        if (/TRAGA|CLUSTER|CABANG|OUTLET|\d/i.test(val)) return val;
      }
    }
    return '';
  }

  // Ambil tujuan outlet dari header PDF Accurate.
  function extractOutletFromPdf(cells: string[], fullText: string): string {
    const text = cells.slice(0, 60).join(' | ') + ' | ' + fullText.slice(0, 2500);
    const patterns = [
      /(?:tujuan[\s|]*outlet|outlet[\s|]*tujuan|tujuan[\s|]*pengiriman|ship[\s|]*to|deliver[\s|]*to)[\s|:：=\-]*([^|\n]{2,60})/i,
      /(?:outlet|customer|pelanggan)[\s|:：=\-]+([^|\n]{2,60})/i,
    ];
    for (const re of patterns) {
      const m = text.match(re);
      if (m) {
        const val = cleanPdfValue(m[1]).split(/\s*\|\s*/)[0].trim();
        if (val && !/^(bbt|bbb)$/i.test(val)) return val;
      }
    }
    return '';
  }

  // Parse PDF using pdfjs-dist with robust state-machine parser for Accurate exports
  async function parsePdf(file: File) {
    setParsing(true);
    setError(null);
    
    try {
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      let fullText = '';
      
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        const strings = content.items.map((item: any) => item.str).join(' | ');
        fullText += strings + '\n';
      }

      // Detect entity from PDF text
      const detected = detectEntityFromPdf(fullText);
      if (detected) {
        setDetectedEntity(detected);
        if (entity === 'ALL' || entity !== detected) {
          setEntityModalOpen(true);
        }
      } else if (entity === 'ALL') {
        setEntityModalOpen(true);
      }

      const lines = fullText.split('\n').filter(l => l.trim().length > 3);
      const cells = lines.join(' | ').split('|').map(c => c.trim()).filter(c => c.length > 0);

      // Try to extract RO metadata + cluster/outlet from the PDF header
      const headerText = cells.join(' ');
      const roMatch = headerText.match(/(?:No\.?\s*(?:SO|RO|Order)|SO|RO)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-\/]{4,})/i);
      if (roMatch && !roNumber) setRoNumber(roMatch[1].trim());
      const clusterFromPdf = extractClusterFromPdf(cells, fullText);
      const outletFromPdf = extractOutletFromPdf(cells, fullText);
      if (clusterFromPdf) setRoCluster(clusterFromPdf);
      if (outletFromPdf) setRoCustomer(outletFromPdf);

      const ent = entity === 'ALL' ? detected || 'BBB' : entity;
      const catalogRes = await fetch(`/api/sku?action=names${ent ? `&ent=${ent}` : ''}`);
      const rawCatalog = catalogRes.ok ? await catalogRes.json() : [];
      // Exclude inactive/archived SKUs from outbound matching — they cannot be picked.
      const catalog = filterActiveSkus(rawCatalog);

      const startIdx = cells.findIndex(c => c.toLowerCase().includes('kuantitas') || c.toLowerCase().includes('pck'));
      const tableCells = startIdx !== -1 ? cells.slice(startIdx + 1) : cells;

      const rawItems: Record<string, number> = {};
      const unitKeywords = ['pcs', 'pack', 'dus', 'bks', 'jrg', 'ikat', 'dus40'];
      let currentItem = '';

      for (let i = 0; i < tableCells.length; i++) {
        const cell = tableCells[i];
        if (!cell) continue;
        if (cell.includes('ACCURATE') || cell.includes('Page Break') || cell.includes('Printed on') || cell.includes('Rincian')) continue;
        if (['nama barang', 'satuan', 'kuantitas', 'dus-20', 'jrg', 'pck'].includes(cell.toLowerCase())) continue;

        const num = parseQty(cell);
        const isUnit = unitKeywords.some(u => cell.toLowerCase().startsWith(u));

        if (!isNaN(num) && num > 0 && currentItem) {
          rawItems[currentItem] = (rawItems[currentItem] || 0) + num;
        } else if (!isUnit && isNaN(num) && cell.length > 1) {
          currentItem = cell;
        }
      }

      const parsed: ParsedLine[] = [];
      let index = 0;

      for (const [skuName, qtyOrdered] of Object.entries(rawItems)) {
        const match = fuzzyMatch(skuName, catalog);
        parsed.push({
          index: index++,
          skuName,
          qtyOrdered,
          matched: !!match.sku,
          matchConfidence: match.score,
          matchedSkuId: match.sku?.skuId,
          suggestion: match.sku?.namaBarang,
        });
      }
      
      setParsedLines(parsed);
      if (parsed.length === 0) {
        setError('Tidak ditemukan data order yang valid di PDF.');
        addToast('error', 'Tidak ditemukan data order yang valid di PDF.');
      } else {
        const matchedCount = parsed.filter(p => p.matched).length;
        setSuccess(`Berhasil mengekstrak ${parsed.length} baris order. ${matchedCount} cocok dengan katalog.`);
        addToast('success', `Berhasil mengekstrak ${parsed.length} baris order. ${matchedCount} cocok.`);
      }
    } catch (e) {
      const msg = 'Gagal parsing PDF: ' + (e as Error).message;
      setError(msg);
      addToast('error', msg);
    } finally {
      setParsing(false);
    }
  }

  // Allocate using FEFO + Rack sequencing
  async function handleAllocate() {
    setAllocating(true);
    setError(null);
    
    try {
      const linesToAllocate = parsedLines.filter(p => p.matched && p.matchedSkuId);
      if (linesToAllocate.length === 0) {
        setError('Tidak ada baris yang cocok dengan katalog. Periksa matching.');
        addToast('error', 'Tidak ada baris yang cocok dengan katalog.');
        return;
      }
      
      const ent = entity === 'ALL' ? detectedEntity : entity;
      if (!ent) {
        setError('Entitas belum dipilih. Pilih entitas terlebih dahulu.');
        addToast('error', 'Entitas belum dipilih.');
        setEntityModalOpen(true);
        return;
      }
      
      const res = await fetch('/api/outbound/allocate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lines: linesToAllocate, entitas: ent }),
      });
      
      if (redirectToLoginIfUnauthorized(res)) return;
      if (!res.ok) throw new Error('Gagal alokasi');
      
      const data = await res.json();
      setAllocations(data.allocations);
      const msg = `Alokasi selesai: ${data.allocations.length} pick points dari ${linesToAllocate.length} SKU.`;
      setSuccess(msg);
      addToast('success', msg);
    } catch (e) {
      const msg = 'Gagal alokasi: ' + (e as Error).message;
      setError(msg);
      addToast('error', msg);
    } finally {
      setAllocating(false);
    }
  }

  // Auto-alokasi FEFO ketika halaman dibuka dari Request Order (?do=...)
  useEffect(() => {
    if (!autoAllocate || parsedLines.length === 0 || allocations.length > 0) return;
    setAutoAllocate(false);
    handleAllocate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAllocate, parsedLines]);

  // Open the RO dialog before confirming
  function openConfirmDialog() {
    setRoError(null);
    setRoDialogOpen(true);
  }

  // Confirm outbound - write to Ledger + Picking List with RO details
  async function handleConfirm() {
    setRoError(null);
    if (!roNumber.trim()) {
      setRoError('RO Number wajib diisi');
      return;
    }

    const ent = entity === 'ALL' ? detectedEntity : entity;
    if (!ent) {
      setRoError('Entitas belum dipilih');
      return;
    }

    setAllocating(true);
    
    try {
      const res = await fetch('/api/outbound/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          allocations,
          roNumber: roNumber.trim(),
          customer: roCustomer.trim(),
          branch: roBranch.trim(),
          cluster: roCluster.trim(),
          outletNama: roCustomer.trim() || roBranch.trim() || undefined,
          roDate,
          entitas: ent,
          doNumber: doContext || undefined,
        }),
      });
      
      const data = await res.json();
      if (redirectToLoginIfUnauthorized(res)) return;
      if (!res.ok) throw new Error(data.error || 'Gagal konfirmasi');
      
      setConfirmed({
        pickingListNo: data.pickingListNo,
        roNumber: data.roNumber,
        customer: data.customer,
        branch: data.branch,
        cluster: data.cluster,
        outletNama: data.outletNama,
        roDate: data.roDate,
        ledgerEntries: data.ledgerEntries,
        allocations,
        doNumber: doContext || undefined,
      });

      setRoDialogOpen(false);
      loadChecklist(data.pickingListNo);
      const msg = `Outbound dikonfirmasi! Picking List #${data.pickingListNo} untuk RO ${data.roNumber} dibuat.`;
      setSuccess(msg);
      addToast('success', msg);

      // Keep allocations for the export view but clear the upload step
      setParsedLines([]);
      setPdfFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';

      // Antrian DO berikutnya (jika generate picking dipilih beberapa sekaligus)
      try {
        const raw = sessionStorage.getItem('doQueue');
        const queue: string[] = raw ? JSON.parse(raw) : [];
        if (queue.length > 0) {
          const [next, ...rest] = queue;
          if (rest.length > 0) sessionStorage.setItem('doQueue', JSON.stringify(rest));
          else sessionStorage.removeItem('doQueue');
          setTimeout(() => {
            if (window.confirm(`Lanjutkan generate picking untuk DO berikutnya: ${next}?`)) {
              window.location.href = `/outbound?do=${encodeURIComponent(next)}`;
            }
          }, 800);
        }
      } catch {
        sessionStorage.removeItem('doQueue');
      }
    } catch (e) {
      const msg = 'Gagal konfirmasi: ' + (e as Error).message;
      setRoError(msg);
      addToast('error', msg);
    } finally {
      setAllocating(false);
    }
  }

  // Download Excel export of the confirmed picking list
  async function handleExportExcel() {
    if (!confirmed || exportLoading) return;
    setExportLoading(true);
    try {
      await downloadFromEndpoint(
        `/api/outbound/export/${encodeURIComponent(confirmed.pickingListNo)}`,
        `PickingList-${confirmed.pickingListNo}.xlsx`
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Gagal mengekspor picking list';
      setError(msg);
      addToast('error', msg);
    } finally {
      setExportLoading(false);
    }
  }

  // Start a new outbound after confirming
  function handleNewOutbound() {
    setConfirmed(null);
    setAllocations([]);
    setParsedLines([]);
    setPdfFile(null);
    setRoNumber('');
    setRoCustomer('');
    setRoBranch('');
    setRoCluster('');
    setRoDate(new Date().toISOString().slice(0, 10));
    setSuccess(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file && file.type === 'application/pdf') {
      setPdfFile(file);
      setError(null);
      setSuccess(null);
      setAllocations([]);
      setConfirmed(null);
    }
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file && file.type === 'application/pdf') {
      setPdfFile(file);
      setError(null);
      setSuccess(null);
      setAllocations([]);
      setConfirmed(null);
    }
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
  }

  const totalQty = allocations.reduce((s, a) => s + a.qtyAllocated, 0);
  const entityLabel = entity === 'ALL' ? 'Semua Entitas' : entity;
  const activeEntity = entity === 'ALL' ? detectedEntity : entity;

  // ==========================================================================
  // TAMPILAN STOCKKEEPER: hanya daftar Picking List (tanpa Upload Rekap PDF)
  // ==========================================================================
  if (isStockkeeper) {
    return (
      <div className="p-6 space-y-5 max-w-6xl mx-auto">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <FileText className="h-6 w-6" /> Picking List
          </h1>
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${ENTITY_COLORS[entity].badge}`}>
              <Globe className="h-3 w-3" /> {entityLabel}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setOperatorRefreshKey((k) => k + 1)}
              disabled={operatorLoading}
            >
              <RefreshCw className={`mr-2 h-4 w-4 ${operatorLoading ? 'animate-spin' : ''}`} /> Segarkan
            </Button>
          </div>
        </div>

        {error && (
          <div className="flex items-center gap-2 p-3 rounded-lg border border-destructive/20 bg-destructive/10 text-destructive text-sm">
            <AlertTriangle className="h-4 w-4" /> {error}
          </div>
        )}

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Daftar Picking List</CardTitle>
            <p className="text-xs text-muted-foreground mt-1">
              Klik picking list untuk melihat semua item yang akan di-pick.
            </p>
          </CardHeader>
          <CardContent>
            {operatorLoading ? (
              <div className="flex justify-center py-10">
                <Loader2 className="h-7 w-7 animate-spin text-primary" />
              </div>
            ) : operatorLists.length === 0 ? (
              <div className="text-center py-10 text-sm text-muted-foreground">
                Belum ada picking list untuk entitas ini.
              </div>
            ) : isNativeApp ? (
              <div className="space-y-2.5">
                {operatorLists.map((pl: any) => {
                  const isOpen = expandedPl === pl.pickingListNo;
                  const items: any[] = pl.items || [];
                  return (
                    <div
                      key={pl.pickingListNo}
                      className="rounded-xl border border-border bg-card/70 overflow-hidden"
                    >
                      <div
                        className="p-3 cursor-pointer active:bg-accent/40 transition-colors"
                        onClick={() => setExpandedPl(isOpen ? null : pl.pickingListNo)}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            {pl.cluster ? (
                              <>
                                <p className="text-sm font-bold leading-snug break-words">{pl.cluster}</p>
                                <p className="font-mono text-[11px] text-muted-foreground break-all">{pl.pickingListNo}</p>
                              </>
                            ) : (
                              <p className="font-mono text-sm font-semibold break-all">{pl.pickingListNo}</p>
                            )}
                            {(pl.outletNama || pl.customer || pl.roNumber) && (
                              <p className="mt-0.5 text-xs text-muted-foreground break-words">
                                {pl.outletNama || pl.customer || '-'}
                                {pl.roNumber ? ` · RO ${pl.roNumber}` : ''}
                              </p>
                            )}
                          </div>
                          <span className={`shrink-0 inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold border ${pl.status === 'CONFIRMED' ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-amber-500/15 text-amber-300 border-amber-500/30'}`}>
                            {pl.status || '-'}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span>Entitas: <b className="text-foreground">{pl.entitas || '-'}</b></span>
                          <span>
                            {pl.date
                              ? new Date(pl.date).toLocaleString('id-ID', {
                                  day: '2-digit', month: 'short', year: 'numeric',
                                  hour: '2-digit', minute: '2-digit',
                                })
                              : '-'}
                          </span>
                          <span><b className="text-foreground">{pl.totalItems ?? items.length}</b> item</span>
                          <span><b className="text-foreground">{pl.totalQty ?? 0}</b> qty</span>
                        </div>
                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary">
                            {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                            {isOpen ? 'Sembunyikan item' : 'Lihat semua item'}
                          </span>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={(e) => {
                              e.stopPropagation();
                              openChecklistFor(pl.pickingListNo);
                            }}
                          >
                            Checklist
                          </Button>
                        </div>
                      </div>
                      {isOpen && (
                        <div className="border-t border-border bg-muted/20 p-3 space-y-2">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Semua Item Picking ({items.length} item · total {pl.totalQty ?? 0} qty)
                          </p>
                          {items.length === 0 ? (
                            <p className="text-sm text-muted-foreground">Tidak ada item pada picking list ini.</p>
                          ) : (
                            <div className="space-y-2">
                              {items.map((it: any, idx: number) => (
                                <div
                                  key={`${pl.pickingListNo}-${it.rackId}-${it.skuName}-${idx}`}
                                  className="flex items-start justify-between gap-3 rounded-lg border border-border bg-background/50 px-3 py-2"
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className="text-sm font-semibold leading-snug break-words">
                                      {it.sequence ? `#${it.sequence} · ` : ''}{it.skuName}
                                    </p>
                                    <p className="mt-0.5 text-xs text-muted-foreground break-words">
                                      Rak <b className="font-mono text-foreground">{it.rackId}</b>
                                      {it.zone ? ` (${it.zone})` : ''} · Exp {it.expiredDate || '-'} · {it.status || '-'}
                                    </p>
                                  </div>
                                  <span className="shrink-0 rounded-lg border border-primary/30 bg-primary/15 px-2 py-0.5 text-sm font-bold text-primary">
                                    {it.qty}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>No Picking List</TableHead>
                      <TableHead>Outlet / RO</TableHead>
                      <TableHead className="text-center">Entitas</TableHead>
                      <TableHead>Tanggal</TableHead>
                      <TableHead className="text-right">Item</TableHead>
                      <TableHead className="text-right">Total Qty</TableHead>
                      <TableHead className="text-center">Status</TableHead>
                      <TableHead className="text-right">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {operatorLists.map((pl: any) => {
                      const isOpen = expandedPl === pl.pickingListNo;
                      const items: any[] = pl.items || [];
                      return (
                        <Fragment key={pl.pickingListNo}>
                          <TableRow
                            className="hover:bg-muted/40 cursor-pointer"
                            onClick={() => setExpandedPl(isOpen ? null : pl.pickingListNo)}
                            title="Klik untuk melihat semua item picking"
                          >
                            <TableCell className="text-sm font-semibold">
                              <span className="inline-flex items-center gap-1.5">
                                {isOpen ? (
                                  <ChevronUp className="h-4 w-4 text-muted-foreground" />
                                ) : (
                                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                                )}
                                <span>
                                  {pl.cluster ? (
                                    <>
                                      <span className="block font-bold leading-snug">{pl.cluster}</span>
                                      <span className="block font-mono text-[11px] font-normal text-muted-foreground">
                                        {pl.pickingListNo}
                                      </span>
                                    </>
                                  ) : (
                                    <span className="font-mono">{pl.pickingListNo}</span>
                                  )}
                                </span>
                              </span>
                            </TableCell>
                            <TableCell className="text-sm">
                              <span className="font-medium">{pl.outletNama || pl.customer || '-'}</span>
                              {pl.roNumber && (
                                <span className="block text-xs text-muted-foreground">RO {pl.roNumber}</span>
                              )}
                            </TableCell>
                            <TableCell className="text-center text-sm">{pl.entitas || '-'}</TableCell>
                            <TableCell className="text-sm whitespace-nowrap">
                              {pl.date
                                ? new Date(pl.date).toLocaleString('id-ID', {
                                    day: '2-digit', month: 'short', year: 'numeric',
                                    hour: '2-digit', minute: '2-digit',
                                  })
                                : '-'}
                            </TableCell>
                            <TableCell className="text-right text-sm">{pl.totalItems ?? items.length}</TableCell>
                            <TableCell className="text-right text-sm font-semibold">{pl.totalQty ?? 0}</TableCell>
                            <TableCell className="text-center">
                              <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold border ${pl.status === 'CONFIRMED' ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-amber-500/15 text-amber-300 border-amber-500/30'}`}>
                                {pl.status || '-'}
                              </span>
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openChecklistFor(pl.pickingListNo);
                                }}
                              >
                                Checklist
                              </Button>
                            </TableCell>
                          </TableRow>
                          {isOpen && (
                            <TableRow className="bg-muted/20 hover:bg-muted/20">
                              <TableCell colSpan={8} className="p-4">
                                <div className="space-y-2">
                                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                    Semua Item Picking ({items.length} item · total {pl.totalQty ?? 0} qty)
                                  </p>
                                  {items.length === 0 ? (
                                    <p className="text-sm text-muted-foreground">Tidak ada item pada picking list ini.</p>
                                  ) : (
                                    <div className="grid gap-2">
                                      {items.map((it: any, idx: number) => (
                                        <div
                                          key={`${pl.pickingListNo}-${it.rackId}-${it.skuName}-${idx}`}
                                          className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background/40 px-3 py-2 text-sm"
                                        >
                                          <div className="min-w-0">
                                            <p className="font-medium truncate">
                                              {it.sequence ? `#${it.sequence} · ` : ''}{it.skuName}
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                              Rak {it.rackId}{it.zone ? ` (${it.zone})` : ''} · Exp {it.expiredDate || '-'} · {it.status || '-'}
                                            </p>
                                          </div>
                                          <span className="font-bold whitespace-nowrap">{it.qty} qty</span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </Fragment>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        {checklist && (
          <Card id="operator-checklist" className="border-primary/30">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center justify-between flex-wrap gap-2">
                <span>Checklist Picker — <span className="font-mono">{checklist.cluster || checklist.pickingListNo}</span></span>
                <span className="text-sm font-normal text-muted-foreground">
                  {checklist.items.filter((i: any) => i.picked).length} dari {checklist.items.length} item disiapkan
                </span>
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                {checklist.outletNama
                  ? `Outlet: ${checklist.outletNama}`
                  : checklist.customer
                    ? `Customer: ${checklist.customer}`
                    : 'Picking umum'}
                {checklist.cluster ? ` • Picking ${checklist.pickingListNo}` : ''}{checklist.doNumber ? ` • DO ${checklist.doNumber}` : ''} • Status picking: {checklist.headerStatus}
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              {isNativeApp ? (
                <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-0.5">
                  {checklist.items.map((item: any) => (
                    <div
                      key={item.itemId}
                      className={`flex items-start gap-3 rounded-xl border p-3 transition-colors ${
                        item.picked
                          ? 'border-emerald-500/40 bg-emerald-500/10'
                          : 'border-border bg-card/60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="mt-1 h-5 w-5 accent-primary cursor-pointer shrink-0"
                        checked={!!item.picked}
                        disabled={packingBusy || checklist.headerStatus === 'CONFIRMED'}
                        onChange={(e) => toggleCheck(item.itemId, e.target.checked)}
                        aria-label={`Tandai ${item.skuName} sudah disiapkan`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-semibold leading-snug break-words">
                            {item.skuName}{' '}
                            <span className="text-xs font-normal text-muted-foreground">({item.satuan})</span>
                          </p>
                          <span className="shrink-0 rounded-lg border border-primary/30 bg-primary/15 px-2 py-0.5 text-sm font-bold text-primary">
                            {item.qtyAllocated}
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span className="font-mono">#{item.sequence || '-'}</span>
                          <span>Rak <b className="font-mono text-foreground">{item.rackId}</b></span>
                          <span>Exp: {item.expiredDate || '-'}</span>
                          {item.picked && <span className="font-semibold text-emerald-600">✓ Siap</span>}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-center">Sudah Disiapkan</TableHead>
                        <TableHead>Seq</TableHead>
                        <TableHead>Rak</TableHead>
                        <TableHead>SKU</TableHead>
                        <TableHead className="text-right">Qty Pick</TableHead>
                        <TableHead>Kedaluwarsa</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {checklist.items.map((item: any) => (
                        <TableRow key={item.itemId} className={item.picked ? 'bg-emerald-500/10' : ''}>
                          <TableCell className="text-center">
                            <input
                              type="checkbox"
                              className="h-5 w-5 accent-primary cursor-pointer"
                              checked={!!item.picked}
                              disabled={packingBusy || checklist.headerStatus === 'CONFIRMED'}
                              onChange={(e) => toggleCheck(item.itemId, e.target.checked)}
                              aria-label={`Tandai ${item.skuName} sudah disiapkan`}
                            />
                          </TableCell>
                          <TableCell className="font-mono">{item.sequence || '-'}</TableCell>
                          <TableCell className="font-medium">{item.rackId}</TableCell>
                          <TableCell>
                            {item.skuName} <span className="text-muted-foreground text-xs">({item.satuan})</span>
                          </TableCell>
                          <TableCell className="text-right font-bold">{item.qtyAllocated}</TableCell>
                          <TableCell>{item.expiredDate || '-'}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              {packingDone && (
                <div className="flex items-center gap-2 p-3 rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-emerald-600 text-sm">
                  <CheckCircle2 className="h-4 w-4" />
                  Packing List {packingDone} berhasil dibuat.
                  <a href="/outbound/packing" className="underline font-medium">Buka Packing List</a>
                </div>
              )}
              <Button
                onClick={handleGeneratePacking}
                disabled={packingBusy || checklist.headerStatus === 'CONFIRMED'}
                className="gap-2 font-semibold w-full sm:w-auto"
              >
                {packingBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {checklist.headerStatus === 'CONFIRMED' ? 'Packing List Sudah Dibuat' : 'Generate Packing List'}
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6 max-w-6xl mx-auto">
      <div className="flex items-center gap-3 flex-wrap">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <FileText className="h-6 w-6" /> Picking List Generator & Alokasi FEFO
        </h1>
        <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${ENTITY_COLORS[entity].badge}`}>
          <Globe className="h-3 w-3" /> {entityLabel}
        </span>
        {detectedEntity && (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border bg-emerald-100 text-emerald-800 border-emerald-300">
            <BadgeCheck className="h-3 w-3" /> Terdeteksi: {detectedEntity}
          </span>
        )}
        {entity === 'ALL' && !activeEntity && (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border bg-amber-100 text-amber-800 border-amber-300">
            <AlertCircle className="h-3 w-3" /> Pilih entitas
          </span>
        )}
      </div>

      {/* Toasts */}
      <div className="fixed top-6 right-6 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 p-4 rounded-lg shadow-lg border min-w-[350px] max-w-md ${
              t.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-destructive/10 border-destructive/20 text-destructive'
            }`}
          >
            {t.type === 'success' ? (
              <CheckCircle2 className="h-5 w-5 flex-shrink-0 mt-0.5 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-5 w-5 flex-shrink-0 mt-0.5 text-destructive" />
            )}
            <div className="flex-1">
              <p className="text-sm font-medium">{t.message}</p>
            </div>
            <button
              onClick={() => removeToast(t.id)}
              className="ml-2 opacity-50 hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>

      {/* Checklist Picker: muat picking list yang sudah dibuat admin */}
      <Card>
        <CardContent className="p-4 flex gap-2 flex-wrap items-end">
          <div className="space-y-1 flex-1 min-w-[220px]">
            <Label className="text-xs">Checklist Picker — Nomor Picking List</Label>
            <Input
              placeholder="PL-261213-123456"
              value={pickingLoadInput}
              onChange={(e) => setPickingLoadInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadChecklist(pickingLoadInput)}
            />
          </div>
          <Button onClick={() => loadChecklist(pickingLoadInput)} disabled={checkLoading} className="gap-1.5">
            {checkLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Muat Checklist
          </Button>
        </CardContent>
      </Card>

      {checklist && (
        <Card className="border-primary/30">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center justify-between flex-wrap gap-2">
              <span>Checklist Picker — <span className="font-mono">{checklist.cluster || checklist.pickingListNo}</span></span>
              <span className="text-sm font-normal text-muted-foreground">
                {checklist.items.filter((i: any) => i.picked).length} dari {checklist.items.length} item disiapkan
              </span>
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              {checklist.outletNama
                ? `Outlet: ${checklist.outletNama}`
                : checklist.customer
                  ? `Customer: ${checklist.customer}`
                  : 'Picking umum'}
              {checklist.cluster ? ` • Picking ${checklist.pickingListNo}` : ''}{checklist.doNumber ? ` • DO ${checklist.doNumber}` : ''} • Status picking: {checklist.headerStatus}
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-center">Sudah Disiapkan</TableHead>
                    <TableHead>Seq</TableHead>
                    <TableHead>Rak</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead className="text-right">Qty Pick</TableHead>
                    <TableHead>Kedaluwarsa</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {checklist.items.map((item: any) => (
                    <TableRow key={item.itemId} className={item.picked ? 'bg-emerald-500/10' : ''}>
                      <TableCell className="text-center">
                        <input
                          type="checkbox"
                          className="h-5 w-5 accent-primary cursor-pointer"
                          checked={!!item.picked}
                          disabled={packingBusy || checklist.headerStatus === 'CONFIRMED'}
                          onChange={(e) => toggleCheck(item.itemId, e.target.checked)}
                          aria-label={`Tandai ${item.skuName} sudah disiapkan`}
                        />
                      </TableCell>
                      <TableCell className="font-mono">{item.sequence || '-'}</TableCell>
                      <TableCell className="font-medium">{item.rackId}</TableCell>
                      <TableCell>
                        {item.skuName} <span className="text-muted-foreground text-xs">({item.satuan})</span>
                      </TableCell>
                      <TableCell className="text-right font-bold">{item.qtyAllocated}</TableCell>
                      <TableCell>{item.expiredDate || '-'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {packingDone && (
              <div className="flex items-center gap-2 p-3 rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-emerald-600 text-sm">
                <CheckCircle2 className="h-4 w-4" />
                Packing List {packingDone} berhasil dibuat.
                <a href="/outbound/packing" className="underline font-medium">Buka Packing List</a>
              </div>
            )}
            <Button
              onClick={handleGeneratePacking}
              disabled={packingBusy || checklist.headerStatus === 'CONFIRMED'}
              className="gap-2 font-semibold"
            >
              {packingBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              {checklist.headerStatus === 'CONFIRMED' ? 'Packing List Sudah Dibuat' : 'Generate Packing List'}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Confirmed Result View */}
      {confirmed ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between flex-wrap gap-2">
              <span className="flex items-center gap-2 text-emerald-700">
                <CheckCircle2 className="h-5 w-5" />{' '}
                {confirmed.cluster ? `Picking List — ${confirmed.cluster}` : 'Picking List Berhasil Dibuat'}
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  data-file-action
                  onClick={handleExportExcel}
                  disabled={exportLoading}
                  className="bg-emerald-600 hover:bg-emerald-700"
                >
                  {exportLoading ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="mr-2 h-4 w-4" />
                  )}
                  {exportLoading ? 'Mengekspor...' : 'Export Excel'}
                </Button>
                <Button variant="outline" onClick={() => window.print()}>
                  <Printer className="mr-2 h-4 w-4" /> Print
                </Button>
                <Button variant="outline" onClick={handleNewOutbound}>
                  <Upload className="mr-2 h-4 w-4" /> Buat Picking List Baru
                </Button>
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* RO Header Details */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4 p-4 rounded-lg bg-muted/50">
              <div>
                <p className="text-xs text-muted-foreground">Picking List No</p>
                <p className="font-mono font-semibold">{confirmed.pickingListNo}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">RO Number</p>
                <p className="font-semibold">{confirmed.roNumber}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Tujuan Outlet</p>
                <p className="font-semibold">{confirmed.outletNama || confirmed.customer || '-'}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Cluster</p>
                <p className="font-semibold">{confirmed.cluster || '-'}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">RO Date</p>
                <p className="font-semibold">{confirmed.roDate}</p>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">
                {confirmed.allocations.length} pick points &middot; Total Qty: <span className="font-bold text-foreground">{confirmed.allocations.reduce((s, a) => s + a.qtyAllocated, 0)}</span>
              </p>
              <p className="text-sm text-muted-foreground">{confirmed.ledgerEntries} entri Ledger tercatat</p>
            </div>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Seq</TableHead>
                    <TableHead>Rak</TableHead>
                    <TableHead>Zona</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead>Qty Pick</TableHead>
                    <TableHead>Expired</TableHead>
                    <TableHead>Sisa Hari</TableHead>
                    <TableHead>Status FEFO</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {confirmed.allocations.map((a, i) => (
                    <TableRow key={`${a.rackId}-${a.skuName}-${i}`}>
                      <TableCell className="font-mono">{a.sequence}</TableCell>
                      <TableCell className="font-medium">{a.rackId}</TableCell>
                      <TableCell>
                        <span className="text-xs px-2 py-0.5 rounded bg-muted">{a.zone}</span>
                      </TableCell>
                      <TableCell>{a.skuName}</TableCell>
                      <TableCell className="font-bold">{a.qtyAllocated}</TableCell>
                      <TableCell>{a.expiredLabel}</TableCell>
                      <TableCell>{a.daysToExpiry === 9999 ? '-' : `${a.daysToExpiry} hari`}</TableCell>
                      <TableCell>
                        <span className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${
                          a.fefoStatus === 'EXPIRED' ? 'bg-red-500/20 text-red-300' :
                          a.fefoStatus === 'KRITIS' ? 'bg-amber-500/20 text-amber-300' :
                          'bg-emerald-500/20 text-emerald-300'
                        }`}>
                          {a.fefoStatus}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Step 1: PDF Upload */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between">
                1. Upload Rekap Order (PDF dari Accurate)
                {pdfFile && <span className="text-sm font-normal text-muted-foreground">{pdfFile.name}</span>}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div
                className="border-2 border-dashed border-border rounded-lg p-8 text-center hover:border-primary/50 transition-colors cursor-pointer"
                onDrop={handleDrop}
                onDragOver={handleDragOver}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf"
                  onChange={handleFileChange}
                  className="hidden"
                  id="pdf-upload"
                />
                <label htmlFor="pdf-upload" className="cursor-pointer">
                  <Upload className="h-12 w-12 mx-auto text-muted-foreground mb-3" />
                  <p className="text-lg font-medium">Drag & Drop PDF di sini</p>
                  <p className="text-sm text-muted-foreground">atau klik untuk browse</p>
                </label>
              </div>

              {pdfFile && !parsing && (
                <Button onClick={() => parsePdf(pdfFile!)} disabled={parsing} className="w-full">
                  <FileText className="mr-2 h-4 w-4" />
                  Parse & Ekstrak Data
                </Button>
              )}

              {parsing && <div className="flex justify-center gap-2"><Loader2 className="animate-spin" /><span>Memproses PDF...</span></div>}
            </CardContent>
          </Card>

          {/* Step 2: Parsed Lines Preview & Manual Edit */}
          {parsedLines.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center justify-between">
                  2. Review & Matching SKU ({parsedLines.filter(p => p.matched).length}/{parsedLines.length} matched)
                  {parsedLines.length > 0 && (
                    <Button variant="outline" size="sm" onClick={() => { setParsedLines([]); setPdfFile(null); if (fileInputRef.current) fileInputRef.current.value = ''; }}>
                      <Trash2 className="mr-1 h-4 w-4" /> Hapus Semua
                    </Button>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {(roCluster || roCustomer) && (
                  <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
                    {roCluster && (
                      <span>Cluster: <b className="text-foreground">{roCluster}</b></span>
                    )}
                    {roCustomer && (
                      <span>Tujuan Outlet: <b className="text-foreground">{roCustomer}</b></span>
                    )}
                  </div>
                )}
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>#</TableHead>
                        <TableHead>Nama Barang (dari PDF)</TableHead>
                        <TableHead>Qty Order</TableHead>
                        <TableHead>Status Match</TableHead>
                        <TableHead>Saran Katalog</TableHead>
                        <TableHead>Aksi</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {parsedLines.map((line) => (
                        <TableRow key={line.index} className={!line.matched ? 'bg-destructive/5' : ''}>
                          <TableCell>{line.index + 1}</TableCell>
                          <TableCell>
                            <Input
                              value={line.skuName}
                              onChange={(e) => setParsedLines(parsedLines.map(p => p.index === line.index ? { ...p, skuName: e.target.value, matched: false } : p))}
                              className="w-full"
                            />
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              min="1"
                              value={line.qtyOrdered}
                              onChange={(e) => setParsedLines(parsedLines.map(p => p.index === line.index ? { ...p, qtyOrdered: parseFloat(e.target.value) || 0 } : p))}
                              className="w-24"
                            />
                          </TableCell>
                          <TableCell>
                            {line.matched ? (
                              <span className="flex items-center gap-1 text-emerald-600">
                                <CheckCircle2 className="h-4 w-4" />
                                <span>{(line.matchConfidence * 100).toFixed(0)}%</span>
                              </span>
                            ) : (
                              <span className="flex items-center gap-1 text-amber-600">
                                <AlertTriangle className="h-4 w-4" />
                                <span>Belum match</span>
                              </span>
                            )}
                          </TableCell>
                          <TableCell>
                            {line.suggestion || '-'}
                          </TableCell>
                          <TableCell>
                            {line.matched ? (
                              <input
                                type="checkbox"
                                className="h-5 w-5 accent-primary cursor-pointer"
                                checked={reviewChecked.has(line.index)}
                                onChange={(e) => {
                                  setReviewChecked((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(line.index);
                                    else next.delete(line.index);
                                    return next;
                                  });
                                }}
                                aria-label={`Tandai ${line.skuName} sudah sesuai`}
                              />
                            ) : (
                              <Button variant="outline" size="sm" onClick={() => {}}>
                                Cari
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                {parsedLines.some(p => p.matched) && (
                  <div className="flex gap-2 mt-4">
                    <Button onClick={handleAllocate} disabled={allocating} variant="outline" className="flex-1">
                      {allocating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Eye className="mr-2 h-4 w-4" />}
                      {allocating ? 'Mengalokasikan...' : 'Alokasikan FEFO'}
                    </Button>
                    {parsedLines.filter(p => p.matched).every(p => reviewChecked.has(p.index)) && parsedLines.filter(p => p.matched).length > 0 && (
                      <Button onClick={openConfirmDialog} className="flex-1">
                        <CheckCircle2 className="mr-2 h-4 w-4" />
                        Submit (Buat Picking List)
                      </Button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Step 3: Allocation Results */}
          {allocations.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center justify-between">
                  3. Hasil Alokasi & Urutan Pick ({allocations.length} pick points)
                  <Button onClick={openConfirmDialog} disabled={allocating}>
                    {allocating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                    Konfirmasi Picking List
                  </Button>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Seq</TableHead>
                        <TableHead>Rak</TableHead>
                        <TableHead>Zona</TableHead>
                        <TableHead>SKU</TableHead>
                        <TableHead>Qty Pick</TableHead>
                        <TableHead>Expired</TableHead>
                        <TableHead>Sisa Hari</TableHead>
                        <TableHead>Status FEFO</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {allocations.map((a, i) => (
                        <TableRow key={`${a.rackId}-${a.skuName}-${i}`}>
                          <TableCell className="font-mono">{a.sequence}</TableCell>
                          <TableCell className="font-medium">{a.rackId}</TableCell>
                          <TableCell>
                            <span className="text-xs px-2 py-0.5 rounded bg-muted">{a.zone}</span>
                          </TableCell>
                          <TableCell>{a.skuName}</TableCell>
                          <TableCell className="font-bold">{a.qtyAllocated}</TableCell>
                          <TableCell>{a.expiredLabel}</TableCell>
                          <TableCell>{a.daysToExpiry === 9999 ? '-' : `${a.daysToExpiry} hari`}</TableCell>
                          <TableCell>
                            <span className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${
                              a.fefoStatus === 'EXPIRED' ? 'bg-red-500/20 text-red-300' :
                              a.fefoStatus === 'KRITIS' ? 'bg-amber-500/20 text-amber-300' :
                              'bg-emerald-500/20 text-emerald-300'
                            }`}>
                              {a.fefoStatus}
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
        </>
      )}

      {error && <div className="p-4 bg-destructive/10 border border-destructive/20 text-destructive rounded-lg">{error}</div>}
      {success && <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg">{success}</div>}

      {/* RO Details Dialog */}
      <Dialog open={roDialogOpen} onOpenChange={setRoDialogOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Detail RO untuk Picking List</DialogTitle>
            <DialogDescription>
              Isi detail Rekap Order sebelum membuat Picking List. Informasi ini akan tercetak pada Excel.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="ro-number">RO Number <span className="text-destructive">*</span></Label>
              <Input
                id="ro-number"
                value={roNumber}
                onChange={(e) => setRoNumber(e.target.value)}
                placeholder="mis. SO-VIT-2026-00123"
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ro-cluster">Cluster (Judul Picking List)</Label>
              <Input
                id="ro-cluster"
                value={roCluster}
                onChange={(e) => setRoCluster(e.target.value)}
                placeholder="mis. BBT TRAGA 2"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="ro-customer">Tujuan Outlet / Customer</Label>
                <Input
                  id="ro-customer"
                  value={roCustomer}
                  onChange={(e) => setRoCustomer(e.target.value)}
                  placeholder="mis. Outlet Tujuan"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ro-branch">Branch / Cabang</Label>
                <Input
                  id="ro-branch"
                  value={roBranch}
                  onChange={(e) => setRoBranch(e.target.value)}
                  placeholder="mis. Vittoria"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="ro-date">Tanggal RO</Label>
              <Input
                id="ro-date"
                type="date"
                value={roDate}
                onChange={(e) => setRoDate(e.target.value)}
              />
            </div>

            <div className="rounded-lg bg-muted/50 p-3 text-sm">
              <p className="text-muted-foreground">
                <span className="font-semibold text-foreground">{allocations.length}</span> pick points &middot; Total Qty{' '}
                <span className="font-semibold text-foreground">{totalQty}</span>
              </p>
            </div>

            {roError && (
              <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm rounded-lg">
                {roError}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setRoDialogOpen(false)} disabled={allocating}>
              Batal
            </Button>
            <Button onClick={handleConfirm} disabled={allocating || !roNumber.trim()}>
              {allocating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
              {allocating ? 'Memproses...' : 'Konfirmasi & Buat Picking List'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Entity Selection Dialog */}
      <Dialog open={entityModalOpen} onOpenChange={setEntityModalOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Globe className="h-5 w-5" /> Pilih Entitas
            </DialogTitle>
            <DialogDescription>
              {detectedEntity
                ? `PDF terdeteksi milik entitas ${detectedEntity}. Konfirmasi atau pilih entitas lain.`
                : 'PDF tidak mengandung nama PT yang dikenali. Pilih entitas untuk outbound ini.'}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 py-2">
            {options.filter(o => o.value !== 'ALL').map((opt) => (
              <Button
                key={opt.value}
                variant={detectedEntity === opt.value ? 'default' : 'outline'}
                className="h-auto py-4 flex flex-col gap-1"
                onClick={() => handleEntitySelect(opt.value as 'BBB' | 'BBT')}
              >
                <span className="text-base font-semibold">{opt.short}</span>
                <span className="text-xs opacity-80 font-normal text-center">{opt.label}</span>
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
