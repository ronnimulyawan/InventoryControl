import { NextResponse } from 'next/server';
import { getLedger, getWarehouse, appendLedgerEntry } from '@/lib/db';
import { auth } from '@/lib/auth';
import { logAuditAction } from '@/lib/audit';
import { jakartaDateKey } from '@/lib/opname-daily';

export const dynamic = 'force-dynamic';

const WRITE_ROLES = ['super-admin'];

function assertCanWrite(role: string | undefined): string | null {
  if (!role || !WRITE_ROLES.includes(role)) {
    return 'Akses ditolak: hanya Super Admin yang dapat mengubah kuantitas stok';
  }
  return null;
}

/**
 * POST /api/inventory/update-qty
 *
 * Mengubah kuantitas bersih satu lot stok (SKU + Rak + Tanggal Kedaluwarsa)
 * dengan mencatat entry penyesuaian ledger sebesar selisihnya
 * (remarks "EDIT_QTY"), sehingga histori tetap utuh dan teraudit.
 *
 * Body: { skuName, rackId, expiredDate, entitas, newQty, asOf? }
 */
export async function POST(request: Request) {
  try {
    const session = await auth();
    const role = (session?.user as { role?: string } | undefined)?.role;
    const denied = assertCanWrite(role);
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });

    const body = await request.json().catch(() => ({}));
    const skuName = String(body?.skuName || '').trim();
    const rackId = String(body?.rackId || '').trim();
    const expiredRaw = String(body?.expiredDate || '').trim();
    const expiredDate = expiredRaw === '-' ? '' : expiredRaw.slice(0, 10);
    const newQty = Number(body?.newQty);
    const asOfRaw = String(body?.asOf || '').trim();
    const asOf = /^\d{4}-\d{2}-\d{2}$/.test(asOfRaw) ? asOfRaw : '';

    if (!skuName || !rackId) {
      return NextResponse.json(
        { error: 'Nama barang dan rak wajib diisi' },
        { status: 400 }
      );
    }
    if (!Number.isFinite(newQty) || newQty < 0) {
      return NextResponse.json(
        { error: 'Kuantitas baru harus berupa angka ≥ 0' },
        { status: 400 }
      );
    }

    const warehouse = await getWarehouse();
    const rack = warehouse.find((w) => w.rackId.toLowerCase() === rackId.toLowerCase());
    if (!rack) {
      return NextResponse.json({ error: `Rak ${rackId} tidak ditemukan` }, { status: 400 });
    }
    const entitas: 'BBB' | 'BBT' = rack.entitas === 'BBT' ? 'BBT' : 'BBB';

    const ledger = await getLedger();
    const skuKey = skuName.trim().toLowerCase();
    let netQty = 0;
    let canonicalName = skuName;
    for (const e of ledger) {
      if (
        e.skuName.trim().toLowerCase() === skuKey &&
        e.rackId === rack.rackId &&
        (e.expiredDate || '') === expiredDate
      ) {
        netQty += e.qtyIn;
        canonicalName = e.skuName;
      }
    }

    if (netQty <= 0) {
      return NextResponse.json(
        { error: `Lot ${skuName} di rak ${rack.rackId} tidak ditemukan atau sudah kosong` },
        { status: 400 }
      );
    }

    const delta = Math.round((newQty - netQty) * 10000) / 10000;
    if (delta === 0) {
      return NextResponse.json({
        success: true,
        unchanged: true,
        skuName: canonicalName,
        rackId: rack.rackId,
        qtyBefore: netQty,
        qtyAfter: newQty,
        delta: 0,
      });
    }

    // Bila sedang melihat stok tanggal lampau, catat penyesuaian pada akhir
    // tanggal tersebut agar tampilan point-in-time ikut berubah.
    const today = jakartaDateKey();
    const timestamp =
      asOf && asOf < today
        ? `${asOf}T23:59:59+07:00`
        : new Date().toISOString();

    await appendLedgerEntry({
      skuName: canonicalName,
      rackId: rack.rackId,
      qtyIn: delta,
      expiredDate: expiredDate || undefined,
      sjNumber: '',
      remarks: `EDIT_QTY ${netQty} -> ${newQty}`,
      entitas,
      timestamp,
    });

    try {
      await logAuditAction({
        userId: session?.user?.email || 'unknown',
        action: 'UPDATE',
        entity: 'ledger',
        recordId: 'edit-stock-qty',
        oldValues: {
          skuName: canonicalName,
          rackId: rack.rackId,
          qty: netQty,
          expiredDate: expiredDate || '-',
          entitas,
        },
        newValues: {
          skuName: canonicalName,
          rackId: rack.rackId,
          qty: newQty,
          delta,
          expiredDate: expiredDate || '-',
          entitas,
        },
      });
    } catch (auditErr) {
      console.error('Edit stock qty audit failed (non-fatal):', auditErr);
    }

    return NextResponse.json({
      success: true,
      skuName: canonicalName,
      rackId: rack.rackId,
      qtyBefore: netQty,
      qtyAfter: newQty,
      delta,
    });
  } catch (error) {
    console.error('Update stock qty error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal mengubah kuantitas stok' },
      { status: 500 }
    );
  }
}
