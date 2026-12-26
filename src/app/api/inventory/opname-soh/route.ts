import { NextResponse } from 'next/server';
import { getStockOpname, getWarehouse } from '@/lib/google-sheets';
import { jakartaDateKey, isOpnameForDate } from '@/lib/opname-daily';

export const dynamic = 'force-dynamic';

/**
 * GET /api/inventory/opname-soh?ent=BBB|BBT|ALL
 *
 * SOH (Stock On Hand) hasil Stock Opname hari ini (Asia/Jakarta) per SKU +
 * entitas — sumber data sama dengan halaman Stock Opname (tabel stock_opname,
 * reset harian). Dipakai untuk kolom "SOH" di menu Inventory; realtime
 * mengikuti perubahan data Stock Opname.
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const entParam = (searchParams.get('ent') || 'ALL').toUpperCase();
    const entity: 'BBB' | 'BBT' | 'ALL' =
      entParam === 'BBB' || entParam === 'BBT' ? entParam : 'ALL';
    const today = jakartaDateKey();

    const [opnameRows, warehouse] = await Promise.all([getStockOpname(), getWarehouse()]);
    const rackEntitas = new Map(
      warehouse.map((w) => [String(w.rackId || '').trim().toLowerCase(), String(w.entitas || '').toUpperCase()])
    );

    const map = new Map<
      string,
      {
        entity: string;
        skuKey: string;
        skuName: string;
        soh: number;
        racks: Set<string>;
        petugas: string;
      }
    >();

    for (const o of opnameRows) {
      // Hanya hitungan hari ini (Asia/Jakarta) — sama dengan reset harian
      // di halaman Stock Opname.
      if (!isOpnameForDate(o.tanggalOpname, today)) continue;

      const ent = (
        o.entitas || rackEntitas.get(String(o.rackId || '').trim().toLowerCase()) || 'BBB'
      ).toUpperCase();
      if (entity !== 'ALL' && ent !== entity) continue;

      const skuName = String(o.skuName || '').trim();
      if (!skuName) continue;
      const skuKey = skuName.toLowerCase();
      const key = `${skuKey}|${ent}`;

      let row = map.get(key);
      if (!row) {
        row = { entity: ent, skuKey, skuName, soh: 0, racks: new Set<string>(), petugas: '' };
        map.set(key, row);
      }
      row.soh += Number(o.qtyFisikSOH) || 0;
      if (o.rackId) row.racks.add(o.rackId);
      if (o.petugas) row.petugas = o.petugas;
    }

    const rows = [...map.values()]
      .map((r) => ({
        entity: r.entity,
        skuKey: r.skuKey,
        skuName: r.skuName,
        soh: r.soh,
        rackCount: r.racks.size,
        petugas: r.petugas,
      }))
      .sort((a, b) =>
        a.skuName.localeCompare(b.skuName, 'id', { numeric: true, sensitivity: 'base' })
      );

    const metaByEntity: Record<
      string,
      { entity: string; date: string; count: number; totalSoh: number }
    > = {};
    for (const r of rows) {
      const m =
        metaByEntity[r.entity] ||
        (metaByEntity[r.entity] = { entity: r.entity, date: today, count: 0, totalSoh: 0 });
      m.count += 1;
      m.totalSoh += r.soh;
    }

    return NextResponse.json(
      { date: today, rows, metaByEntity },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('Opname SOH API error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memuat SOH Stock Opname' },
      { status: 500 }
    );
  }
}
