import { NextResponse } from 'next/server';
import { updateStockOpnameSOH, syncStockOpnameWithSystem, getStockOpname, getStockOpnameHistory, getWarehouse, EntityFilter, seedUnitCost, getCatalog, getInventoryLots } from '@/lib/google-sheets';
import { jakartaDateKey, normalizeOpnameDate } from '@/lib/opname-daily';
import { auth } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const action = searchParams.get('action');
    const entParam = searchParams.get('ent')?.toUpperCase();
    const entity: EntityFilter = (entParam === 'BBB' || entParam === 'BBT' || entParam === 'ALL') ? entParam : 'ALL';

    switch (action) {
      case 'list': {
        const [inventoryLots, warehouse, catalog, opnameRows] = await Promise.all([
          getInventoryLots(),
          getWarehouse(),
          getCatalog(),
          getStockOpname(),
        ]);

        // Map catalog unit cost by lowercase SKU name
        const costMap = new Map(catalog.map(c => [c.namaBarang.toLowerCase(), c.unitCost]));
        // Map catalog activeFlag by lowercase SKU name (missing = active)
        const activeMap = new Map(
          catalog.map(c => [c.namaBarang.toLowerCase(), c.activeFlag ?? true])
        );
        // Stored opname rows (real tanggal/petugas/catatan) by rack+SKU
        const opnameMap = new Map(
          opnameRows.map(o => [`${o.rackId}|${o.skuName.toLowerCase()}`, o])
        );

        // Filter inventory lots by entity
        const entityWarehouse = entity && entity !== 'ALL'
          ? warehouse.filter(w => w.entitas === entity)
          : warehouse;
        const entityRackIds = new Set(entityWarehouse.map(w => w.rackId));

        const filteredAndMapped = inventoryLots
          .filter(l => entityRackIds.has(l.nomorRak))
          .filter(l => l.namaBarang !== '-')
          // Exclude inactive SKUs from the opname work list.
          .filter(l => activeMap.get(l.namaBarang.toLowerCase()) ?? true)
          .map(l => {
            const unitCost = costMap.get(l.namaBarang.toLowerCase()) || 0;
            const variance = l.soh - l.qtySistem; // already calculated by getInventoryLots
            const selisihRp = variance * unitCost;

            // Determine tolerance status
            const absVariance = Math.abs(variance);
            const akurasiPct =
              l.qtySistem > 0 ? (l.soh / l.qtySistem) * 100 : l.soh === 0 ? 100 : 0;
            const accuracyDiff = Math.abs(100 - akurasiPct);
            let toleranceStatus: 'Akurat' | 'Toleransi' | 'Selisih';
            if (absVariance === 0) {
              toleranceStatus = 'Akurat';
            } else if (absVariance <= 1 || accuracyDiff <= 1.0) {
              toleranceStatus = 'Toleransi';
            } else {
              toleranceStatus = 'Selisih';
            }

            const stored = opnameMap.get(`${l.nomorRak}|${l.namaBarang.toLowerCase()}`);
            // Reset harian: petugas/catatan/tanggal hanya dari hitungan hari
            // ini (Asia/Jakarta); sisanya dianggap belum dihitung hari ini.
            const storedToday =
              stored && normalizeOpnameDate(stored.tanggalOpname) === jakartaDateKey()
                ? stored
                : undefined;

            return {
              rackId: l.nomorRak,
              skuName: l.namaBarang,
              qtySistem: l.qtySistem,
              qtyFisikSOH: l.soh,
              variance: variance,
              selisihRp: selisihRp,
              toleranceStatus: toleranceStatus as 'Akurat' | 'Toleransi' | 'Selisih',
              akurasi: `${l.akurasi.toFixed(2)}%`,
              tanggalOpname: storedToday?.tanggalOpname || '',
              petugas: storedToday?.petugas || '',
              catatan: storedToday?.catatan || '',
              unitCost: unitCost,
            };
          });

        return NextResponse.json(filteredAndMapped);
      }

      case 'sync': {
        const syncSession = await auth();
        const syncRole = (syncSession?.user as any)?.role as string | undefined;
        if (syncRole !== 'super-admin' && syncRole !== 'manager') {
          return NextResponse.json({ error: 'Forbidden: hanya Super Admin/Manager' }, { status: 403 });
        }
        await syncStockOpnameWithSystem();
        return NextResponse.json({ success: true, message: 'Stock Opname synchronized with system quantities.' });
      }

      case 'seed-cost': {
        const seedSession = await auth();
        const seedRole = (seedSession?.user as any)?.role as string | undefined;
        if (seedRole !== 'super-admin' && seedRole !== 'manager') {
          return NextResponse.json({ error: 'Forbidden: hanya Super Admin/Manager' }, { status: 403 });
        }
        const result = await seedUnitCost();
        return NextResponse.json({ success: true, message: 'Unit costs seeded successfully.', result });
      }

      case 'history': {
        // Riwayat opname per rentang tanggal (untuk pencarian & unduhan).
        const dateRe = /^\d{4}-\d{2}-\d{2}$/;
        const today = jakartaDateKey();
        const fromRaw = searchParams.get('from') || '';
        const toRaw = searchParams.get('to') || '';
        const from = dateRe.test(fromRaw) ? fromRaw : today;
        const to = dateRe.test(toRaw) ? toRaw : today;
        const [lo, hi] = from <= to ? [from, to] : [to, from];
        const rows = await getStockOpnameHistory(lo, hi, entity);
        return NextResponse.json(rows);
      }

      default:
        return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
    }
  } catch (error) {
    console.error('Stock Opname API error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch stock opname data' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();

    // Validate required fields
    if (!body.rackId) {
      return NextResponse.json(
        { error: 'Rack ID wajib diisi' },
        { status: 400 }
      );
    }
    if (!body.skuName) {
      return NextResponse.json(
        { error: 'Nama SKU wajib diisi' },
        { status: 400 }
      );
    }
    if (body.qtyFisikSOH === undefined || body.qtyFisikSOH === null) {
      return NextResponse.json(
        { error: 'Qty Fisik (SOH) wajib diisi' },
        { status: 400 }
      );
    }

    // Validate rack belongs to entity (if provided)
    if (body.entitas) {
      const warehouse = await getWarehouse();
      const rackInfo = warehouse.find(w => w.rackId === body.rackId);
      if (rackInfo && rackInfo.entitas !== body.entitas) {
        return NextResponse.json(
          { error: `Rack ${body.rackId} bukan milik entitas ${body.entitas}` },
          { status: 400 }
        );
      }
    }

    const qtyFisikSOH = Number(body.qtyFisikSOH);
    if (!Number.isFinite(qtyFisikSOH) || qtyFisikSOH < 0) {
      return NextResponse.json(
        { error: 'Qty Fisik (SOH) harus berupa angka >= 0' },
        { status: 400 }
      );
    }

    await updateStockOpnameSOH(
      body.rackId,
      body.skuName,
      qtyFisikSOH,
      body.petugas || '',
      body.catatan || ''
    );

    return NextResponse.json({ 
      success: true, 
      message: 'Stock Opname (SOH) berhasil disimpan.' 
    });
  } catch (error) {
    console.error('Stock Opname update error:', error);
    return NextResponse.json(
      { error: 'Gagal menyimpan Stock Opname' },
      { status: 500 }
    );
  }
}