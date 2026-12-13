import { NextResponse } from 'next/server';
import {
  getLedger,
  getWarehouse,
  appendLedgerEntry,
  isStageRack,
  stageEntityForRack,
} from '@/lib/db';
import { auth } from '@/lib/auth';
import { logAuditAction } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/inbound/place
 *
 * Langkah 2 inbound (Stockkeeper): pindahkan qty dari Stage ke rak tujuan
 * sambil mengisi tanggal kedaluwarsa.
 * Body: { skuName, entitas, fromStageRackId, toRackId, qty, expiredDate }
 * Semua pengguna terautentikasi (middleware) dapat menempatkan;
 * validasi stok Stage, entitas rak, dan kapasitas rak tujuan ditegakkan.
 */
export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const skuName = String(body?.skuName || '').trim();
    const entitasRaw = String(body?.entitas || '').trim().toUpperCase();
    const fromStageRackId = String(body?.fromStageRackId || '').trim();
    const toRackId = String(body?.toRackId || '').trim();
    const qty = Number(body?.qty);
    const expiredDate = String(body?.expiredDate || '').trim().slice(0, 10);

    if (!skuName || !fromStageRackId || !toRackId) {
      return NextResponse.json(
        { error: 'Nama barang, rak Stage, dan rak tujuan wajib diisi' },
        { status: 400 }
      );
    }
    if (entitasRaw !== 'BBB' && entitasRaw !== 'BBT') {
      return NextResponse.json({ error: 'Entitas wajib dipilih (BBB atau BBT)' }, { status: 400 });
    }
    const entitas = entitasRaw as 'BBB' | 'BBT';
    if (!Number.isFinite(qty) || qty <= 0) {
      return NextResponse.json({ error: 'Qty penempatan harus berupa angka > 0' }, { status: 400 });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiredDate)) {
      return NextResponse.json(
        { error: 'Tanggal kedaluwarsa wajib diisi dengan format yang benar (YYYY-MM-DD)' },
        { status: 400 }
      );
    }
    const expParts = expiredDate.split('-').map(Number);
    const expDate = new Date(Date.UTC(expParts[0], expParts[1] - 1, expParts[2]));
    if (
      isNaN(expDate.getTime()) ||
      expDate.getUTCFullYear() !== expParts[0] ||
      expDate.getUTCMonth() !== expParts[1] - 1 ||
      expDate.getUTCDate() !== expParts[2]
    ) {
      return NextResponse.json({ error: 'Tanggal kedaluwarsa tidak valid' }, { status: 400 });
    }

    // Rak asal harus rak Stage milik entitas barang (semua varian nama:
    // Stage-11/Stage C11 untuk BBT, Stage-12/Stage C12 untuk BBB).
    if (stageEntityForRack(fromStageRackId) !== entitas) {
      return NextResponse.json(
        {
          error: `Barang ${entitas} harus diambil dari rak Stage entitas ${entitas} (Stage-11/Stage C11 untuk BBT, Stage-12/Stage C12 untuk BBB), bukan ${fromStageRackId}`,
        },
        { status: 400 }
      );
    }
    if (isStageRack(toRackId)) {
      return NextResponse.json(
        { error: 'Rak tujuan tidak boleh rak Stage' },
        { status: 400 }
      );
    }
    if (fromStageRackId.toLowerCase() === toRackId.toLowerCase()) {
      return NextResponse.json({ error: 'Rak asal dan tujuan tidak boleh sama' }, { status: 400 });
    }

    const [ledger, warehouse] = await Promise.all([getLedger(), getWarehouse()]);
    const rackByLower = new Map(warehouse.map((w) => [w.rackId.toLowerCase(), w]));
    const dest = rackByLower.get(toRackId.toLowerCase());
    if (!dest) {
      return NextResponse.json({ error: `Rak tujuan ${toRackId} tidak ditemukan` }, { status: 400 });
    }
    if (dest.status !== 'Active') {
      return NextResponse.json({ error: `Rak tujuan ${toRackId} tidak aktif` }, { status: 400 });
    }
    if (dest.entitas !== entitas) {
      return NextResponse.json(
        {
          error: `Rak tujuan ${dest.rackId} milik entitas ${dest.entitas}, tidak sesuai dengan entitas barang (${entitas})`,
        },
        { status: 400 }
      );
    }

    // Stok tersedia di rak Stage asal — SEMUA bucket kedaluwarsa dihitung
    // (termasuk stok hasil import yang sudah berekspirasi), di-netting per
    // kedaluwarsa. Entitas mengikuti rak asal (sudah divalidasi di atas).
    const skuKey = skuName.trim().toLowerCase();
    const lotMapPlace = new Map<string, { skuName: string; expiredDate: string; qty: number }>();
    let canonicalName = skuName;
    for (const e of ledger) {
      if (
        e.skuName.trim().toLowerCase() === skuKey &&
        e.rackId.trim().toLowerCase() === fromStageRackId.toLowerCase()
      ) {
        const exp = e.expiredDate || '';
        const cur = lotMapPlace.get(exp) || { skuName: e.skuName, expiredDate: exp, qty: 0 };
        cur.qty += e.qtyIn;
        lotMapPlace.set(exp, cur);
        canonicalName = e.skuName;
      }
    }
    // FEFO di Stage: lot terawal kedaluwarsanya dikeluarkan lebih dulu;
    // bucket tanpa kedaluwarsa paling akhir.
    const sourceLots = [...lotMapPlace.values()]
      .filter((l) => l.qty > 0)
      .sort((a, b) => {
        const ta = a.expiredDate
          ? new Date(a.expiredDate + 'T00:00:00').getTime()
          : Number.POSITIVE_INFINITY;
        const tb = b.expiredDate
          ? new Date(b.expiredDate + 'T00:00:00').getTime()
          : Number.POSITIVE_INFINITY;
        return ta - tb;
      });
    const available = sourceLots.reduce((s, l) => s + l.qty, 0);
    if (qty > available) {
      return NextResponse.json(
        {
          error: `Qty penempatan (${qty}) melebihi stok di ${fromStageRackId} (${available})`,
        },
        { status: 400 }
      );
    }

    // Destination capacity (only when a limit is configured).
    if (dest.maxQty !== null && dest.maxQty !== undefined) {
      const currentDst = ledger
        .filter((e) => e.rackId.toLowerCase() === dest.rackId.toLowerCase())
        .reduce((sum, e) => sum + e.qtyIn, 0);
      if (currentDst + qty > dest.maxQty) {
        return NextResponse.json(
          {
            error: `Rak tujuan ${dest.rackId} melebihi batas qty (saat ini ${currentDst}, batas ${dest.maxQty}, penempatan ${qty}). Naikkan batas di Pengaturan Rak.`,
          },
          { status: 400 }
        );
      }
    }

    // Potong lot Stage per kedaluwarsa (FEFO), lalu masukkan ke rak tujuan
    // dengan kedaluwarsa baru dari Stockkeeper. Kompensasi penuh bila gagal.
    const takes: Array<{ expiredDate: string; take: number }> = [];
    let remainingPlace = qty;
    for (const lot of sourceLots) {
      if (remainingPlace <= 0) break;
      const take = Math.min(remainingPlace, lot.qty);
      if (take > 0) {
        takes.push({ expiredDate: lot.expiredDate, take });
        remainingPlace -= take;
      }
    }

    for (const t of takes) {
      await appendLedgerEntry({
        skuName: canonicalName,
        rackId: fromStageRackId,
        qtyIn: -t.take,
        expiredDate: t.expiredDate || undefined,
        remarks: `STAGE_TO_RACK ke ${dest.rackId}`,
        entitas,
      });
    }

    const writtenDest: Array<{ expiredDate: string; take: number }> = [];
    try {
      for (const t of takes) {
        await appendLedgerEntry({
          skuName: canonicalName,
          rackId: dest.rackId,
          qtyIn: t.take,
          expiredDate,
          remarks: `STAGE_TO_RACK dari ${fromStageRackId}`,
          entitas,
        });
        writtenDest.push(t);
      }
    } catch (err) {
      // Kompensasi: batalkan entri tujuan yang terlanjur masuk, lalu
      // kembalikan semua pengambilan ke rak Stage pada kedaluwarsa asalnya.
      for (const t of writtenDest) {
        try {
          await appendLedgerEntry({
            skuName: canonicalName,
            rackId: dest.rackId,
            qtyIn: -t.take,
            expiredDate,
            remarks: 'STAGE_TO_RACK_ROLLBACK dari kegagalan penempatan',
            entitas,
          });
        } catch {
          // best effort — error asli lebih penting
        }
      }
      for (const t of takes) {
        try {
          await appendLedgerEntry({
            skuName: canonicalName,
            rackId: fromStageRackId,
            qtyIn: t.take,
            expiredDate: t.expiredDate || undefined,
            remarks: `STAGE_TO_RACK_ROLLBACK dari kegagalan ke ${dest.rackId}`,
            entitas,
          });
        } catch {
          // best effort — error asli lebih penting
        }
      }
      throw err;
    }

    try {
      await logAuditAction({
        userId: session.user.email,
        action: 'INSERT',
        entity: 'ledger',
        recordId: 'inbound-place',
        newValues: {
          skuName: canonicalName,
          fromStageRackId,
          toRackId: dest.rackId,
          qty,
          expiredDate,
          entitas,
        },
      });
    } catch (auditErr) {
      console.error('Inbound place audit failed (non-fatal):', auditErr);
    }

    return NextResponse.json({
      success: true,
      skuName: canonicalName,
      fromStageRackId,
      toRackId: dest.rackId,
      qty,
      expiredDate,
      entitas,
    });
  } catch (error) {
    console.error('Inbound place error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal menempatkan barang dari Stage' },
      { status: 500 }
    );
  }
}
