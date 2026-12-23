import { NextResponse } from 'next/server';
import { updateStockOpnameSOH, syncStockOpnameWithSystem, getStockOpname, getStockOpnameHistory, getWarehouse, EntityFilter, seedUnitCost, getCatalog, getStockAsOf } from '@/lib/google-sheets';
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
        const today = jakartaDateKey();
        // Sumber data HARUS sama dengan menu Inventory (getStockAsOf per hari
        // ini WIB + entitas yang sama) agar nama barang & nomor rak selalu
        // identik antara Inventory dan Stock Opname (termasuk di aplikasi).
        const [stockLots, warehouse, catalog, opnameRows] = await Promise.all([
          getStockAsOf(today, entity),
          getWarehouse(),
          getCatalog(),
          getStockOpname(),
        ]);

        // Harga satuan per nama (+entitas; nama bisa sama antar BBB/BBT).
        const costByNameEnt = new Map(
          catalog.map(c => [`${c.namaBarang.toLowerCase()}|${c.entitas}`, c.unitCost])
        );
        const costByName = new Map<string, number>();
        for (const c of catalog) {
          const k = c.namaBarang.toLowerCase();
          if (!costByName.has(k)) costByName.set(k, c.unitCost);
        }
        // Stored opname rows (real tanggal/petugas/catatan) by rack+SKU
        const opnameMap = new Map(
          opnameRows.map(o => [`${o.rackId}|${o.skuName.toLowerCase()}`, o])
        );

        // Urutan zona sama dengan menu Inventory.
        const ZONE_ORDER: Record<string, number> = {
          RACKING: 1,
          FLOOR: 2,
          CONTAINER: 3,
          FREEZER: 4,
        };
        const rackZone = new Map(
          warehouse.map((w) => [w.rackId, String(w.jenisLokasi || '').trim().toUpperCase()])
        );

        // Agregasi per rak+SKU+entitas: opname dihitung fisik per rak+SKU
        // (satu SOH per rak+SKU), jadi lot-lot kedaluwarsa dalam rak yang sama
        // digabung menjadi satu baris dengan qty total.
        interface OpnameAgg {
          rackId: string;
          skuName: string;
          entitas: string;
          qtySistem: number;
        }
        const groups = new Map<string, OpnameAgg>();
        for (const l of stockLots) {
          const key = `${l.rackId}|${l.skuName.toLowerCase()}|${l.entitas}`;
          const g = groups.get(key) ?? {
            rackId: l.rackId,
            skuName: l.skuName,
            entitas: l.entitas,
            qtySistem: 0,
          };
          g.qtySistem += l.qty;
          groups.set(key, g);
        }

        const filteredAndMapped = [...groups.values()]
          .map((g) => {
            const stored = opnameMap.get(`${g.rackId}|${g.skuName.toLowerCase()}`);
            // Reset harian: petugas/catatan/tanggal hanya dari hitungan hari
            // ini (Asia/Jakarta); sisanya dianggap belum dihitung hari ini.
            const storedToday =
              stored && normalizeOpnameDate(stored.tanggalOpname) === today
                ? stored
                : undefined;
            return { g, storedToday };
          })
          .filter(({ g, storedToday }) => g.qtySistem > 0 || storedToday)
          .map(({ g, storedToday }) => {
            const unitCost =
              costByNameEnt.get(`${g.skuName.toLowerCase()}|${g.entitas}`) ??
              costByName.get(g.skuName.toLowerCase()) ??
              0;
            const qtyFisikSOH = storedToday ? storedToday.qtyFisikSOH : 0;
            const variance = qtyFisikSOH - g.qtySistem;
            const selisihRp = variance * unitCost;

            // Determine tolerance status
            const absVariance = Math.abs(variance);
            const akurasiPct =
              g.qtySistem > 0
                ? (qtyFisikSOH / g.qtySistem) * 100
                : qtyFisikSOH === 0
                  ? 100
                  : 0;
            const accuracyDiff = Math.abs(100 - akurasiPct);
            let toleranceStatus: 'Akurat' | 'Toleransi' | 'Selisih';
            if (absVariance === 0) {
              toleranceStatus = 'Akurat';
            } else if (absVariance <= 1 || accuracyDiff <= 1.0) {
              toleranceStatus = 'Toleransi';
            } else {
              toleranceStatus = 'Selisih';
            }

            return {
              rackId: g.rackId,
              skuName: g.skuName,
              qtySistem: g.qtySistem,
              qtyFisikSOH,
              variance,
              selisihRp,
              toleranceStatus,
              akurasi: `${akurasiPct.toFixed(2)}%`,
              tanggalOpname: storedToday?.tanggalOpname || '',
              petugas: storedToday?.petugas || '',
              catatan: storedToday?.catatan || '',
              unitCost,
            };
          })
          .sort((a, b) => {
            const zoneA = ZONE_ORDER[rackZone.get(a.rackId) || ''] ?? 99;
            const zoneB = ZONE_ORDER[rackZone.get(b.rackId) || ''] ?? 99;
            if (zoneA !== zoneB) return zoneA - zoneB;
            const byRack = a.rackId.localeCompare(b.rackId, 'id', {
              numeric: true,
              sensitivity: 'base',
            });
            if (byRack !== 0) return byRack;
            return a.skuName.localeCompare(b.skuName, 'id', {
              numeric: true,
              sensitivity: 'base',
            });
          });

        return NextResponse.json(filteredAndMapped, {
          headers: { 'Cache-Control': 'no-store, max-age=0' },
        });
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