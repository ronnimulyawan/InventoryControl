'use client';

import { useState, useEffect, Suspense } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ArrowLeft, ArrowRight, Download, Loader2, Printer, QrCode, Globe } from 'lucide-react';
import { useEntity } from '@/hooks/useEntity';
import { ENTITY_COLORS } from '@/lib/constants';

interface RackLabel {
  rackId: string;
  skuName: string;
  jenisLokasi: string;
  barcode: string;
  qrUrl: string;
  entitas?: string;
  /** Semua entitas yang ada di dalam rak ini (master rak + stok ledger). */
  entitasList?: string[];
}

type RackLevel = 'A' | 'B' | 'C';

interface RackingGroup {
  key: string;
  baseRackId: string;
  entitas?: string;
  entitasList: string[];
  jenisLokasi: string;
  levels: Array<{ level: RackLevel; label: RackLabel }>;
}

type DisplayItem =
  | { type: 'racking'; group: RackingGroup }
  | { type: 'single'; label: RackLabel };

const LEVEL_POSITION: Record<RackLevel, string> = {
  C: 'Atas',
  B: 'Tengah',
  A: 'Bawah',
};

// Urutan tampilan dari atas ke bawah: C (atas) -> B (tengah) -> A (bawah)
const LEVEL_ORDER: RackLevel[] = ['C', 'B', 'A'];

function todayJakarta(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/**
 * Arah panah per baris racking:
 * baris ganjil (A0101, A0103, ...) -> kiri
 * baris genap  (A0102, A0104, ...) -> kanan
 */
function getRowDirection(baseRackId: string): 'left' | 'right' {
  const digits = baseRackId.match(/(\d+)$/)?.[1] || '';
  const lastDigit = Number(digits.slice(-1));
  return Number.isFinite(lastDigit) && lastDigit % 2 === 0 ? 'right' : 'left';
}

function buildDisplayItems(labels: RackLabel[]): DisplayItem[] {
  const rackingMap = new Map<string, RackLabel[]>();
  const order: Array<{ type: 'racking'; key: string } | { type: 'single'; label: RackLabel }> = [];

  for (const label of labels) {
    const isRacking = label.jenisLokasi?.toUpperCase() === 'RACKING';
    const match = isRacking ? label.rackId.match(/^(.+?)([ABC])$/i) : null;

    if (match) {
      const base = match[1].toUpperCase();
      const key = base;
      if (!rackingMap.has(key)) {
        rackingMap.set(key, []);
        order.push({ type: 'racking', key });
      }
      rackingMap.get(key)!.push(label);
    } else {
      order.push({ type: 'single', label });
    }
  }

  const items: DisplayItem[] = [];
  for (const entry of order) {
    if (entry.type === 'single') {
      items.push({ type: 'single', label: entry.label });
      continue;
    }

    const list = rackingMap.get(entry.key) || [];
    if (!list.length) continue;

    const first = list[0];
    const baseRackId = first.rackId.replace(/[ABC]$/i, '');

    const existingByLevel = new Map<RackLevel, RackLabel>();
    for (const label of list) {
      const level = (label.rackId.match(/([ABC])$/i)?.[1]?.toUpperCase() || '') as RackLevel;
      if (LEVEL_ORDER.includes(level)) existingByLevel.set(level, label);
    }

    // Selalu tampilkan 3 level (C atas, B tengah, A bawah). Jika level belum
    // ada di master/label (misal rak masih kosong / belum terdaftar), buat
    // label placeholder agar QR tetap tercetak.
    const levels = LEVEL_ORDER.map((level) => {
      const existing = existingByLevel.get(level);
      if (existing) return { level, label: existing };
      const rackId = `${baseRackId}${level}`;
      return {
        level,
        label: {
          rackId,
          skuName: '-',
          jenisLokasi: first.jenisLokasi || 'RACKING',
          barcode: rackId,
          qrUrl: '',
          entitas: first.entitas,
          entitasList: first.entitasList,
        },
      };
    });

    // Gabungkan semua entitas yang ada di rak (dari master + stok ledger).
    const entSet = new Set<string>();
    for (const label of list) {
      if (label.entitas) entSet.add(label.entitas);
      for (const e of label.entitasList || []) {
        if (e) entSet.add(e);
      }
    }
    const entitasList = [...entSet].filter(Boolean).sort();

    items.push({
      type: 'racking',
      group: {
        key: entry.key,
        baseRackId,
        entitas: first.entitas,
        entitasList,
        jenisLokasi: first.jenisLokasi,
        levels,
      },
    });
  }

  return items;
}

function LabelsPageContent() {
  const { entity, badge } = useEntity();
  const [labels, setLabels] = useState<RackLabel[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const entityLabel = entity === 'ALL' ? 'Semua Entitas' : entity;
  const displayItems = buildDisplayItems(labels);
  const rackingItems = displayItems.filter(
    (item): item is { type: 'racking'; group: RackingGroup } => item.type === 'racking'
  );
  const singleItems = displayItems.filter(
    (item): item is { type: 'single'; label: RackLabel } => item.type === 'single'
  );

  useEffect(() => {
    const ent = entity === 'ALL' ? '' : entity;
    async function load() {
      setLoading(true);
      try {
        const res = await fetch(`/api/rack?action=labels${ent ? `&ent=${ent}` : ''}`);
        if (res.ok) setLabels(await res.json());
      } catch (e) {
        console.error('Failed to load labels', e);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [entity]);

  function handlePrint() {
    window.print();
  }

  async function handleDownloadPdf() {
    if (!displayItems.length || downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      const [jspdfMod, qrcodeMod] = await Promise.all([import('jspdf'), import('qrcode')]);
      const { jsPDF } = jspdfMod;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const qrcode: any = qrcodeMod;
      const toDataURL: (text: string, opts?: Record<string, unknown>) => Promise<string> =
        qrcode.toDataURL || qrcode.default?.toDataURL;

      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const qrCache = new Map<string, string>();
      const getQr = async (rackId: string) => {
        const cached = qrCache.get(rackId);
        if (cached) return cached;
        const url = `${origin}/inbound/scan/${encodeURIComponent(rackId)}`;
        const dataUrl = await toDataURL(url, {
          margin: 1,
          width: 240,
          errorCorrectionLevel: 'M',
          color: { dark: '#000000', light: '#ffffff' },
        });
        qrCache.set(rackId, dataUrl);
        return dataUrl;
      };

      const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
      const pageW = 210;
      let hasPage = false;
      const nextPageIfNeeded = () => {
        if (!hasPage) {
          hasPage = true;
          return;
        }
        pdf.addPage();
      };

      const truncateText = (text: string, maxWidth: number, fontSize: number, bold = false) => {
        pdf.setFont('helvetica', bold ? 'bold' : 'normal');
        pdf.setFontSize(fontSize);
        if (pdf.getTextWidth(text) <= maxWidth) return text;
        let out = text;
        while (out.length > 1 && pdf.getTextWidth(`${out}...`) > maxWidth) out = out.slice(0, -1);
        return `${out}...`;
      };

      const drawArrow = (cx: number, cy: number, dir: 'left' | 'right', len = 6) => {
        const x1 = dir === 'left' ? cx + len / 2 : cx - len / 2;
        const x2 = dir === 'left' ? cx - len / 2 : cx + len / 2;
        const head = 2.1;
        const dirSign = dir === 'left' ? 1 : -1;
        pdf.setDrawColor(0);
        pdf.setLineWidth(0.6);
        pdf.line(x1, cy, x2, cy);
        pdf.line(x2, cy, x2 + dirSign * head, cy - head / 1.2);
        pdf.line(x2, cy, x2 + dirSign * head, cy + head / 1.2);
      };

      // ---------- RACKING LABELS: 2 kolom x 2 baris per halaman ----------
      const groups = rackingItems.map((it) => it.group);
      const CARD_W = 64;
      const CARD_H = 118;
      const COL_GAP = 12;
      const ROW_GAP = 6;
      const gridStartX = (pageW - (CARD_W * 2 + COL_GAP)) / 2;
      const gridStartY = 10;

      for (let i = 0; i < groups.length; i++) {
        const pos = i % 4;
        if (pos === 0) nextPageIfNeeded();
        const col = pos % 2;
        const row = Math.floor(pos / 2);
        const x = gridStartX + col * (CARD_W + COL_GAP);
        const y = gridStartY + row * (CARD_H + ROW_GAP);
        const group = groups[i];
        const direction = getRowDirection(group.baseRackId);

        pdf.setDrawColor(0);
        pdf.setLineWidth(0.5);
        pdf.roundedRect(x, y, CARD_W, CARD_H, 2, 2);

        // Header
        const headerH = 21;
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(6);
        pdf.setTextColor(110);
        const entText = group.entitasList.length ? ` · ${group.entitasList.join(' · ')}` : '';
        pdf.text(`RACK RACKING${entText}`, x + CARD_W / 2, y + 4.2, { align: 'center' });
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(17);
        pdf.setTextColor(0);
        pdf.text(group.baseRackId, x + CARD_W / 2, y + 12.2, { align: 'center' });
        drawArrow(x + CARD_W / 2 - 9, y + 17, direction, 6.5);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(6.5);
        pdf.setTextColor(80);
        pdf.text(direction === 'left' ? 'KIRI' : 'KANAN', x + CARD_W / 2 - 4.5, y + 18.8, { align: 'left' });
        pdf.setDrawColor(0);
        pdf.setLineWidth(0.6);
        pdf.line(x, y + headerH, x + CARD_W, y + headerH);

        // 3 level rows
        const levelH = (CARD_H - headerH) / 3;
        for (let li = 0; li < group.levels.length; li++) {
          const { level, label } = group.levels[li];
          const ly = y + headerH + li * levelH;
          if (li > 0) {
            pdf.setDrawColor(140);
            pdf.setLineWidth(0.3);
            pdf.setLineDashPattern([1.2, 1.2], 0);
            pdf.line(x, ly, x + CARD_W, ly);
            pdf.setLineDashPattern([], 0);
            pdf.setDrawColor(0);
          }
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(5.8);
          pdf.setTextColor(120);
          pdf.text(`LEVEL ${level} · ${LEVEL_POSITION[level].toUpperCase()}`, x + CARD_W / 2, ly + 3.8, {
            align: 'center',
          });

          const qrData = await getQr(label.rackId);
          const qrSize = 17.5;
          const qrX = x + (CARD_W - qrSize) / 2;
          const qrY = ly + 5.2;
          pdf.addImage(qrData, 'PNG', qrX, qrY, qrSize, qrSize);

          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(11);
          pdf.setTextColor(0);
          pdf.text(label.rackId, x + CARD_W / 2, qrY + qrSize + 4.3, { align: 'center' });

          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(6.5);
          pdf.setTextColor(40);
          const skuText = truncateText(label.skuName || '-', CARD_W - 6, 6.5);
          pdf.text(skuText, x + CARD_W / 2, qrY + qrSize + 8.2, { align: 'center' });
        }
        pdf.setLineWidth(0.5);
      }

      // ---------- SINGLE LABELS (non-racking): 2 kolom x 6 baris ----------
      const singles = singleItems.map((it) => it.label);
      const S_W = 90;
      const S_H = 38;
      const S_GAP_X = 6;
      const S_GAP_Y = 4;
      const sStartX = (pageW - (S_W * 2 + S_GAP_X)) / 2;
      const sStartY = 10;
      const perPage = 12;

      for (let i = 0; i < singles.length; i++) {
        const pos = i % perPage;
        if (pos === 0) nextPageIfNeeded();
        const col = pos % 2;
        const row = Math.floor(pos / 2);
        const x = sStartX + col * (S_W + S_GAP_X);
        const y = sStartY + row * (S_H + S_GAP_Y);
        const label = singles[i];
        const entList = label.entitasList?.length
          ? label.entitasList
          : label.entitas
            ? [label.entitas]
            : [];

        pdf.setDrawColor(0);
        pdf.setLineWidth(0.5);
        pdf.roundedRect(x, y, S_W, S_H, 2, 2);

        const qrData = await getQr(label.rackId);
        const qrSize = 26;
        pdf.addImage(qrData, 'PNG', x + 4, y + (S_H - qrSize) / 2, qrSize, qrSize);

        const tx = x + 34;
        const maxTextW = S_W - 38;
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(5.5);
        pdf.setTextColor(120);
        pdf.text('PALLET CODE', tx, y + 8);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(12);
        pdf.setTextColor(0);
        pdf.text(label.rackId, tx, y + 14.5);
        if (entList.length) {
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(5.5);
          pdf.setTextColor(120);
          pdf.text('ENTITAS', tx, y + 19.5);
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(7);
          pdf.setTextColor(0);
          pdf.text(truncateText(entList.join(' · '), maxTextW, 7, true), tx, y + 23.5);
        }
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(5.5);
        pdf.setTextColor(120);
        pdf.text('SKU NAME', tx, y + 27.5);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7);
        pdf.setTextColor(0);
        pdf.text(truncateText(label.skuName || '-', maxTextW, 7, true), tx, y + 31.2);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(5.5);
        pdf.setTextColor(120);
        pdf.text('ZONE / AREA', tx, y + 34.6);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(6.5);
        pdf.setTextColor(0);
        pdf.text(label.jenisLokasi || '-', tx + 17, y + 34.6);
      }

      const fileEntity = entityLabel.replace(/\s+/g, '-');
      const fileName = `Label-Rak-${fileEntity}-${todayJakarta()}.pdf`;
      const blob = pdf.output('blob');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 5000);
    } catch (e) {
      console.error('Gagal membuat PDF label:', e);
      alert('Gagal membuat file PDF label.');
    } finally {
      setDownloadingPdf(false);
    }
  }

  function qrImageUrl(rackId: string) {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const url = `${origin}/inbound/scan/${encodeURIComponent(rackId)}`;
    return `https://api.qrserver.com/v1/create-qr-code/?size=120x120&data=${encodeURIComponent(url)}`;
  }

  return (
    <div className="p-6 space-y-6 max-w-6xl mx-auto">
      <div className="flex justify-between items-center print:hidden flex-wrap gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <QrCode className="h-6 w-6" /> Rack Labeling
          </h1>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" onClick={handleDownloadPdf} disabled={loading || downloadingPdf || displayItems.length === 0}>
            {downloadingPdf ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Download className="mr-2 h-4 w-4" />
            )}
            {downloadingPdf ? 'Menyiapkan PDF...' : 'Download PDF'}
          </Button>
          <Button onClick={handlePrint} disabled={loading}>
            <Printer className="mr-2 h-4 w-4" /> Cetak Semua Label
          </Button>
          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${badge.badge}`}>
            <Globe className="h-3 w-3 mr-1" /> {entityLabel}
          </span>
        </div>
      </div>

      {loading ? (
        <div className="flex flex-col items-center justify-center py-12 gap-2">
          <Loader2 className="animate-spin h-6 w-6 text-primary" />
          <p className="text-sm text-muted-foreground">Memuat label...</p>
        </div>
      ) : labels.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          <p className="font-medium">Belum ada rak untuk dicetak labelnya.</p>
          <p className="text-sm mt-1">
            Tambahkan rak di Pengaturan Rak / Master Data terlebih dahulu, lalu muat ulang halaman ini.
          </p>
        </div>
      ) : (
        <>
          {rackingItems.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 print:grid-cols-2 print:max-w-[140mm] print:mx-auto print:justify-items-center print:gap-3">
              {rackingItems.map(({ group }) => {
                const direction = getRowDirection(group.baseRackId);
                const ArrowIcon = direction === 'left' ? ArrowLeft : ArrowRight;
                return (
                  <div
                    key={`racking-${group.key}`}
                    className="border-2 border-black rounded-lg bg-white text-black break-inside-avoid overflow-hidden flex flex-col print:w-[64mm]"
                  >
                    {/* Header baris: A0101 + arah panah */}
                    <div className="border-b-2 border-black px-2 py-1.5 text-center">
                      <p className="text-[9px] uppercase text-gray-500 font-semibold leading-none">
                        Rack Racking{group.entitasList.length ? ` · ${group.entitasList.join(' · ')}` : ''}
                      </p>
                      <p className="text-2xl font-black leading-tight">{group.baseRackId}</p>
                      <div
                        className="flex items-center justify-center gap-1 mt-0.5"
                        aria-label={`Arah ${direction === 'left' ? 'kiri' : 'kanan'}`}
                      >
                        <ArrowIcon className="h-6 w-6" strokeWidth={3} />
                        <span className="text-[9px] uppercase font-bold tracking-wide text-gray-600">
                          {direction === 'left' ? 'Kiri' : 'Kanan'}
                        </span>
                      </div>
                    </div>

                    {/* 3 level disusun vertikal: C (atas), B (tengah), A (bawah) */}
                    <div className="divide-y-2 divide-dashed divide-gray-400 flex-1">
                      {group.levels.map(({ level, label }) => (
                        <div key={label.rackId} className="flex flex-col items-center px-2 py-1.5 text-center">
                          <p className="text-[9px] uppercase text-gray-500 font-semibold leading-none mb-1">
                            Level {level} · {LEVEL_POSITION[level]}
                          </p>
                          <img
                            src={qrImageUrl(label.rackId)}
                            alt={`QR ${label.rackId}`}
                            width={64}
                            height={64}
                            className="h-16 w-16 shrink-0"
                          />
                          <p className="text-lg font-black leading-tight mt-0.5">{label.rackId}</p>
                          <p className="text-[10px] font-semibold text-gray-700 truncate max-w-full">
                            {label.skuName}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {singleItems.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 print:grid-cols-2 print:gap-2">
              {singleItems.map(({ label }) => (
                <div
                  key={label.rackId}
                  className="border-2 border-black rounded-lg p-4 flex items-center gap-4 bg-white text-black break-inside-avoid"
                >
                  {/* QR Code */}
                  <img
                    src={qrImageUrl(label.rackId)}
                    alt={`QR ${label.rackId}`}
                    width={120}
                    height={120}
                    className="shrink-0"
                  />
                  {/* Label Text */}
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] uppercase text-gray-500 font-semibold">Pallet Code</p>
                    <p className="text-2xl font-black leading-none mb-2">{label.rackId}</p>
                    {(() => {
                      const entList = label.entitasList?.length
                        ? label.entitasList
                        : label.entitas
                          ? [label.entitas]
                          : [];
                      if (!entList.length) return null;
                      return (
                        <>
                          <p className="text-[10px] uppercase text-gray-500 font-semibold">Entitas</p>
                          <p className="text-xs font-semibold mb-1">{entList.join(' · ')}</p>
                        </>
                      );
                    })()}
                    <p className="text-[10px] uppercase text-gray-500 font-semibold">SKU Name</p>
                    <p className="text-sm font-bold truncate mb-1">{label.skuName}</p>
                    <p className="text-[10px] uppercase text-gray-500 font-semibold">Zone / Area</p>
                    <p className="text-xs font-semibold">{label.jenisLokasi}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <style jsx global>{`
        @media print {
          body { background: white; }
          nav, aside, .print\\:hidden { display: none !important; }
          @page { margin: 10mm; size: A4; }
        }
      `}</style>
    </div>
  );
}

export default function LabelsPage() {
  return (
    <Suspense fallback={<div className="p-6"><div className="container mx-auto"><p className="text-muted-foreground">Memuat label…</p></div></div>}>
      <LabelsPageContent />
    </Suspense>
  );
}
