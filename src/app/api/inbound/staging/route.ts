import { NextResponse } from 'next/server';
import { getLedger, STAGE_RACK_IDS } from '@/lib/db';

export const dynamic = 'force-dynamic';

/**
 * GET /api/inbound/staging
 * Antrean barang di rak Stage (belum ditempatkan Operator ke rak tujuan).
 * Mengelompokkan net qty per (SKU + Entitas + Rak Stage), qty > 0 saja.
 */
export async function GET() {
  try {
    const ledger = await getLedger();
    const stageSet = new Set(STAGE_RACK_IDS.map((s) => s.toLowerCase()));

    interface StagedLot {
      skuName: string;
      entitas: string;
      stageRackId: string;
      qty: number;
      sjNumbers: string[];
      lastInboundAt: string;
    }
    const map = new Map<string, StagedLot & { sjSet: Set<string> }>();

    for (const e of ledger) {
      if (!stageSet.has(e.rackId.toLowerCase())) continue;
      const key = `${e.skuName.trim().toLowerCase()}|${e.entitas}|${e.rackId.toLowerCase()}`;
      let lot = map.get(key);
      if (!lot) {
        lot = {
          skuName: e.skuName,
          entitas: e.entitas,
          stageRackId: e.rackId,
          qty: 0,
          sjNumbers: [],
          sjSet: new Set<string>(),
          lastInboundAt: '',
        };
        map.set(key, lot);
      }
      lot.qty += e.qtyIn;
      if (e.sjNumber && !lot.sjSet.has(e.sjNumber)) lot.sjSet.add(e.sjNumber);
      if (e.timestamp && e.timestamp > lot.lastInboundAt) lot.lastInboundAt = e.timestamp;
    }

    const lots: StagedLot[] = [...map.values()]
      .filter((l) => l.qty > 0)
      .map((l) => ({
        skuName: l.skuName,
        entitas: l.entitas,
        stageRackId: l.stageRackId,
        qty: l.qty,
        sjNumbers: [...l.sjSet],
        lastInboundAt: l.lastInboundAt,
      }))
      .sort(
        (a, b) =>
          a.entitas.localeCompare(b.entitas) || a.skuName.localeCompare(b.skuName)
      );

    return NextResponse.json({
      lots,
      totals: {
        lotCount: lots.length,
        totalQty: lots.reduce((s, l) => s + l.qty, 0),
      },
    });
  } catch (error) {
    console.error('Inbound staging queue error:', error);
    return NextResponse.json(
      { error: 'Gagal memuat antrean staging' },
      { status: 500 }
    );
  }
}
