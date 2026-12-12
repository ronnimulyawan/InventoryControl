import { NextResponse } from 'next/server';
import { getWarehouse, getRackStockTotals, EntityFilter } from '@/lib/db';
import * as XLSX from 'xlsx';

export const dynamic = 'force-dynamic';

/**
 * GET /api/rack-settings/export?ent=BBB|BBT|ALL
 * Download daftar rak (dengan stok saat ini & batas qty) sebagai Excel.
 * File hasil export dapat diedit lalu diimpor kembali (round-trip).
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const entParam = searchParams.get('ent')?.toUpperCase();
    const valid = ['BBB', 'BBT', 'ALL'] as const;
    const entity: EntityFilter = valid.includes(entParam as any)
      ? (entParam as EntityFilter)
      : 'ALL';

    const [warehouse, totals] = await Promise.all([
      getWarehouse(),
      getRackStockTotals(),
    ]);

    let racks = warehouse;
    if (entity !== 'ALL') racks = racks.filter((w) => w.entitas === entity);
    racks = [...racks].sort((a, b) => a.rackId.localeCompare(b.rackId));

    const wb = XLSX.utils.book_new();
    const wsData: (string | number)[][] = [];

    wsData.push(['DAFTAR RAK GUDANG']);
    wsData.push([`Entitas: ${entity}`]);
    wsData.push([`Dihasilkan: ${new Date().toLocaleString('id-ID')}`]);
    wsData.push(['']);
    wsData.push(['No', 'Nomor Rak', 'Jenis Lokasi', 'Entitas', 'Status', 'Stok Saat Ini', 'Batas Qty']);

    racks.forEach((r, i) => {
      wsData.push([
        i + 1,
        r.rackId,
        r.jenisLokasi,
        r.entitas,
        r.status,
        totals.get(r.rackId) || 0,
        r.maxQty === null ? '' : r.maxQty,
      ]);
    });

    const ws = XLSX.utils.aoa_to_sheet(wsData);
    ws['!cols'] = [
      { wch: 6 },
      { wch: 16 },
      { wch: 16 },
      { wch: 10 },
      { wch: 12 },
      { wch: 14 },
      { wch: 12 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Daftar Rak');

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    const filename = `Rak_${entity}_${new Date().toISOString().slice(0, 10)}.xlsx`;

    return new NextResponse(buf as any, {
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': String((buf as any).length),
      },
    });
  } catch (error) {
    console.error('Rack export error:', error);
    return NextResponse.json(
      { error: 'Gagal mengekspor daftar rak', detail: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
