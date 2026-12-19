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

  async function handleDownloadExcel() {
    if (!displayItems.length) return;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const rows: (string | number)[][] = [
      ['Tipe', 'Baris / Rak', 'Level', 'Posisi', 'Kode Rak', 'Arah', 'Entitas', 'SKU Name', 'QR URL', 'QR Image URL'],
    ];

    for (const item of displayItems) {
      if (item.type === 'racking') {
        const { group } = item;
        const direction = getRowDirection(group.baseRackId);
        for (const { level, label } of group.levels) {
          const qrTarget = `${origin}/inbound/scan/${encodeURIComponent(label.rackId)}`;
          rows.push([
            'RACKING',
            group.baseRackId,
            level,
            LEVEL_POSITION[level],
            label.rackId,
            direction === 'left' ? 'Kiri' : 'Kanan',
            group.entitasList.join(' · '),
            label.skuName,
            qrTarget,
            qrImageUrl(label.rackId),
          ]);
        }
      } else {
        const { label } = item;
        const entList = label.entitasList?.length
          ? label.entitasList
          : label.entitas
            ? [label.entitas]
            : [];
        rows.push([
          'SINGLE',
          label.rackId,
          '-',
          '-',
          label.rackId,
          '-',
          entList.join(' · '),
          label.skuName,
          `${origin}/inbound/scan/${encodeURIComponent(label.rackId)}`,
          qrImageUrl(label.rackId),
        ]);
      }
    }

    const XLSX = await import('xlsx');
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [12, 14, 8, 10, 12, 8, 18, 30, 48, 60].map((wch) => ({ wch }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Label Rak');
    XLSX.writeFile(wb, `Label-Rak-${entityLabel.replace(/\s+/g, '-')}-${todayJakarta()}.xlsx`);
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
          <Button variant="outline" onClick={handleDownloadExcel} disabled={loading || displayItems.length === 0}>
            <Download className="mr-2 h-4 w-4" /> Download Excel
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
