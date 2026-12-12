import { NextResponse } from 'next/server';
import { getLedger, appendLedgerEntry } from '@/lib/db';
import { auth } from '@/lib/auth';
import { logAuditAction } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const WRITE_ROLES = ['super-admin', 'manager'];

function assertCanWrite(role: string | undefined): string | null {
  if (!role || !WRITE_ROLES.includes(role)) {
    return 'Akses ditolak: hanya Super Admin dan Manager yang dapat menghapus item stok';
  }
  return null;
}

/**
 * POST /api/inventory/delete-lot
 *
 * Menghapus satu lot stok (SKU + Rak + Tanggal Kadaluwarsa) dari Inventory
 * dengan mencatat entry penyesuaian sebesar -qty bersih lot tersebut
 * (remarks "DELETE_STOCK"), sehingga lot menjadi nol — historis Ledger
 * tetap utuh dan teraudit.
 *
 * Body: { skuName, rackId, expiredDate, entitas }
 */
export async function POST(request: Request) {
  try {
    const session = await auth();
    const role = (session?.user as any)?.role as string | undefined;
    const denied = assertCanWrite(role);
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });

    const body = await request.json().catch(() => ({}));
    const skuName = String(body?.skuName || '').trim();
    const rackId = String(body?.rackId || '').trim();
    const entitasRaw = String(body?.entitas || '').trim().toUpperCase();
    const expiredDateRaw = String(body?.expiredDate || '').trim();
    const expiredDate = expiredDateRaw === '-' ? '' : expiredDateRaw.slice(0, 10);

    if (!skuName || !rackId) {
      return NextResponse.json({ error: 'Nama barang dan rak wajib diisi' }, { status: 400 });
    }
    if (entitasRaw !== 'BBB' && entitasRaw !== 'BBT') {
      return NextResponse.json({ error: 'Entitas wajib dipilih (BBB atau BBT)' }, { status: 400 });
    }
    const entitas = entitasRaw as 'BBB' | 'BBT';

    const ledger = await getLedger();
    const skuKey = skuName.trim().toLowerCase();
    let netQty = 0;
    let canonicalName = skuName;
    for (const e of ledger) {
      if (
        e.skuName.trim().toLowerCase() === skuKey &&
        e.rackId === rackId &&
        (e.expiredDate || '') === expiredDate
      ) {
        netQty += e.qtyIn;
        canonicalName = e.skuName;
      }
    }

    if (netQty <= 0) {
      return NextResponse.json(
        { error: `Lot ${skuName} di rak ${rackId} sudah kosong atau tidak ditemukan` },
        { status: 400 }
      );
    }

    await appendLedgerEntry({
      skuName: canonicalName,
      rackId,
      qtyIn: -netQty,
      expiredDate: expiredDate || undefined,
      sjNumber: '',
      remarks: 'DELETE_STOCK',
      entitas,
    });

    try {
      await logAuditAction({
        userId: session?.user?.email || 'unknown',
        action: 'DELETE',
        entity: 'ledger',
        recordId: 'delete-stock-lot',
        newValues: {
          skuName: canonicalName,
          rackId,
          qtyDeleted: netQty,
          expiredDate: expiredDate || '-',
          entitas,
        },
      });
    } catch (auditErr) {
      console.error('Delete stock audit failed (non-fatal):', auditErr);
    }

    return NextResponse.json({
      success: true,
      skuName: canonicalName,
      rackId,
      deletedQty: netQty,
      expiredDate: expiredDate || '-',
    });
  } catch (error) {
    console.error('Delete stock lot error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal menghapus item stok' },
      { status: 500 }
    );
  }
}
