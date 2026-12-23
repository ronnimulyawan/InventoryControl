import { NextResponse } from 'next/server';
import { getStockAsOf, EntityFilter } from '@/lib/db';
import { jakartaDateKey } from '@/lib/opname-daily';
import * as XLSX from 'xlsx';

export const dynamic = 'force-dynamic';

/**
 * GET /api/inventory/export?ent=BBB|BBT|ALL&asOf=YYYY-MM-DD
 * Export stok gudang per tanggal (level lot) ke Excel (.xlsx):
 * Nomor SKU | Nama Barang | Entitas | Nomor Rak | Qty | Tanggal Kadaluwarsa
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const entParam = searchParams.get('ent')?.toUpperCase();
    const valid = ['BBB', 'BBT', 'ALL'] as const;
    const entity: EntityFilter = valid.includes(entParam as any)
      ? (entParam as EntityFilter)
      : 'ALL';

    const today = jakartaDateKey();
    const asOfRaw = searchParams.get('asOf') || '';
    const asOf = /^\d{4}-\d{2}-\d{2}$/.test(asOfRaw) ? asOfRaw : today;

    const lots = await getStockAsOf(asOf, entity);

    const wb = XLSX.utils.book_new();
    const wsData: (string | number)[][] = [];

    wsData.push(['STOK GUDANG PER TANGGAL']);
    wsData.push([`Tanggal Stok: ${asOf}`]);
    wsData.push([`Entitas: ${entity}`]);
    wsData.push([`Dihasilkan: ${new Date().toLocaleString('id-ID')}`]);
    wsData.push(['']);
    wsData.push(['No', 'Nomor SKU', 'Nama Barang', 'Entitas', 'Nomor Rak', 'Qty', 'Tanggal Kadaluwarsa']);

    let totalQty = 0;
    lots.forEach((lot, i) => {
      totalQty += lot.qty;
      wsData.push([
        i + 1,
        lot.skuId || '-',
        lot.skuName,
        lot.entitas,
        lot.rackId,
        lot.qty,
        lot.expiredDate,
      ]);
    });

    wsData.push(['']);
    wsData.push(['TOTAL', '', '', '', '', totalQty, '']);

    const ws = XLSX.utils.aoa_to_sheet(wsData);
    ws['!cols'] = [
      { wch: 6 },
      { wch: 14 },
      { wch: 42 },
      { wch: 10 },
      { wch: 14 },
      { wch: 10 },
      { wch: 20 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Stok per Tanggal');

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    const filename = `Stok_${entity}_${asOf}.xlsx`;

    return new NextResponse(buf as any, {
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': String((buf as any).length),
      },
    });
  } catch (error) {
    console.error('Inventory export error:', error);
    return NextResponse.json(
      { error: 'Gagal mengekspor stok', detail: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
