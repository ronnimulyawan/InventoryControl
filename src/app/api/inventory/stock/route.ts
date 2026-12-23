import { NextResponse } from 'next/server';
import { getStockAsOf, EntityFilter } from '@/lib/db';
import { jakartaDateKey } from '@/lib/opname-daily';

export const dynamic = 'force-dynamic';

/**
 * GET /api/inventory/stock?ent=BBB|BBT|ALL&asOf=YYYY-MM-DD
 *
 * Stok gudang per tanggal (point-in-time), level lot:
 * Nama Barang | Nomor Rak | Qty | Tanggal Kadaluwarsa.
 * Default asOf = hari ini.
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

    return NextResponse.json({
      entity,
      asOf,
      lots,
      totals: {
        lotCount: lots.length,
        totalQty: lots.reduce((s, l) => s + l.qty, 0),
        skuCount: new Set(lots.map((l) => l.skuName.toLowerCase())).size,
      },
    });
  } catch (error) {
    console.error('Inventory stock API error:', error);
    return NextResponse.json(
      { error: 'Gagal mengambil stok gudang' },
      { status: 500 }
    );
  }
}
