import { NextResponse } from 'next/server';
import { submitInbound, getWarehouse, getLedger, WarehouseRack, EntityFilter } from '@/lib/google-sheets'; // Import getWarehouse and EntityFilter

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { entitas, ...inboundData } = body; // Destructure entitas from body

    // Validate required fields
    if (!entitas || (entitas !== 'BBB' && entitas !== 'BBT')) {
      return NextResponse.json(
        { error: 'Entitas wajib dipilih (BBB atau BBT)' },
        { status: 400 }
      );
    }

    if (!inboundData.namaBarang) {
      return NextResponse.json(
        { error: 'Nama Barang wajib diisi' },
        { status: 400 }
      );
    }
    
    if (!inboundData.totalQty || inboundData.totalQty <= 0) {
      return NextResponse.json(
        { error: 'Total Qty harus lebih dari 0' },
        { status: 400 }
      );
    }

    // Validate rack quantities sum equals totalQty
    const rackQtys = [
      inboundData.qtyRack1 || 0,
      inboundData.qtyRack2 || 0,
      inboundData.qtyRack3 || 0,
      inboundData.qtyRack4 || 0,
      inboundData.qtyRack5 || 0,
      inboundData.qtyRack6 || 0,
    ];
    
    // Reject negative / non-finite rack quantities (a signed sum must not
    // hide e.g. -5 on one rack offset by +15 on another).
    const rawRackQtys = [
      inboundData.qtyRack1,
      inboundData.qtyRack2,
      inboundData.qtyRack3,
      inboundData.qtyRack4,
      inboundData.qtyRack5,
      inboundData.qtyRack6,
    ];
    if (
      rawRackQtys.some(
        (q) =>
          q !== undefined &&
          q !== null &&
          (!Number.isFinite(Number(q)) || Number(q) < 0)
      )
    ) {
      return NextResponse.json(
        { error: 'Qty rack tidak boleh negatif atau tidak valid' },
        { status: 400 }
      );
    }

    const rackSum = rackQtys.reduce((sum, qty) => sum + qty, 0);
    
    if (rackSum !== inboundData.totalQty) {
      return NextResponse.json(
        { error: `Total Qty Rack (${rackSum}) harus sama dengan Total Qty Inbound (${inboundData.totalQty})` },
        { status: 400 }
      );
    }

    // Validate each rack with qty has a rack name
    const racks = [
      { rack: inboundData.rack1, qty: inboundData.qtyRack1 },
      { rack: inboundData.rack2, qty: inboundData.qtyRack2 },
      { rack: inboundData.rack3, qty: inboundData.qtyRack3 },
      { rack: inboundData.rack4, qty: inboundData.qtyRack4 },
      { rack: inboundData.rack5, qty: inboundData.qtyRack5 },
      { rack: inboundData.rack6, qty: inboundData.qtyRack6 },
    ];

    for (const r of racks) {
      if (r.qty && r.qty > 0 && !r.rack) {
        return NextResponse.json(
          { error: 'Setiap rack dengan qty harus memiliki nama rack' },
          { status: 400 }
        );
      }
    }

    // Validate racks belong to the specified entity
    const warehouse = await getWarehouse();
    const rackMap = new Map(warehouse.map(w => [w.rackId.toLowerCase(), w.entitas]));

    for (const r of racks) {
      if (r.rack && r.qty && r.qty > 0) {
        const rackEntity = rackMap.get(r.rack.toLowerCase());
        if (!rackEntity) {
          return NextResponse.json(
            { error: `Rack ${r.rack} tidak ditemukan dalam database warehouse` },
            { status: 400 }
          );
        }
        if (rackEntity !== entitas) {
          return NextResponse.json(
            { error: `Rack ${r.rack} milik entitas ${rackEntity}, tidak sesuai dengan entitas inbound ${entitas}` },
            { status: 400 }
          );
        }
      }
    }

    // Validate rack capacity limits (only racks with a configured limit;
    // maxQty null = unlimited).
    const ledger = await getLedger();
    const rackTotals = new Map<string, number>();
    for (const e of ledger) {
      const k = e.rackId.toLowerCase();
      rackTotals.set(k, (rackTotals.get(k) || 0) + e.qtyIn);
    }
    const rackInfo = new Map(warehouse.map((w) => [w.rackId.toLowerCase(), w]));
    // Aggregate submitted qty per canonical rack first (the same rack may
    // appear in several slots) so capacity is checked once per rack.
    const inboundByRack = new Map<string, { rackId: string; qty: number }>();
    for (const r of racks) {
      if (r.rack && r.qty && r.qty > 0) {
        const key = r.rack.toLowerCase();
        const prev = inboundByRack.get(key);
        inboundByRack.set(key, {
          rackId: r.rack,
          qty: (prev?.qty || 0) + r.qty,
        });
      }
    }
    for (const { rackId, qty } of inboundByRack.values()) {
      const info = rackInfo.get(rackId.toLowerCase());
      if (info && info.maxQty !== null && info.maxQty !== undefined) {
        const current = rackTotals.get(rackId.toLowerCase()) || 0;
        if (current + qty > info.maxQty) {
          return NextResponse.json(
            {
              error: `Rak ${rackId} melebihi batas qty (saat ini ${current}, batas ${info.maxQty}, inbound ${qty}). Naikkan batas di Pengaturan Rak.`,
            },
            { status: 400 }
          );
        }
      }
    }

    const result = await submitInbound({ ...inboundData, entitas });
    return NextResponse.json(result);
  } catch (error) {
    console.error('Inbound API error:', error);
    return NextResponse.json(
      { error: 'Gagal menyimpan data inbound', detail: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}