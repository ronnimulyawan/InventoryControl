import { NextResponse } from 'next/server';
import { getLedger, appendLedgerEntry } from '@/lib/db';
import { auth } from '@/lib/auth';
import { logAuditAction } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const WRITE_ROLES = ['super-admin'];

function assertCanWrite(role: string | undefined): string | null {
  if (!role || !WRITE_ROLES.includes(role)) {
    return 'Akses ditolak: hanya Super Admin yang dapat mengubah tanggal kedaluwarsa';
  }
  return null;
}

/**
 * POST /api/inventory/update-expiry
 *
 * Mengubah tanggal kedaluwarsa satu lot stok (SKU + Rak + Tanggal lama)
 * menjadi tanggal baru dengan mencatat dua entry ledger penyesuaian:
 * -qty di tanggal lama dan +qty di tanggal baru (remarks "UPDATE_EXPIRY"),
 * sehingga stok berpindah tanggal kedaluwarsa tanpa mengubah total qty dan
 * historis Ledger tetap utuh dan teraudit.
 *
 * Body: { skuName, rackId, oldExpiredDate, newExpiredDate, entitas }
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
    const oldRaw = String(body?.oldExpiredDate || '').trim();
    const newRaw = String(body?.newExpiredDate || '').trim();
    const oldExpiredDate = oldRaw === '-' ? '' : oldRaw.slice(0, 10);
    const newExpiredDate = newRaw === '-' ? '' : newRaw.slice(0, 10);

    if (!skuName || !rackId) {
      return NextResponse.json({ error: 'Nama barang dan rak wajib diisi' }, { status: 400 });
    }
    if (entitasRaw !== 'BBB' && entitasRaw !== 'BBT') {
      return NextResponse.json({ error: 'Entitas wajib dipilih (BBB atau BBT)' }, { status: 400 });
    }
    // Tanggal baru wajib valid (YYYY-MM-DD); kosong berarti tanpa kedaluwarsa tidak diizinkan di sini.
    if (!newExpiredDate || isNaN(new Date(newExpiredDate + 'T00:00:00').getTime())) {
      return NextResponse.json({ error: 'Tanggal kedaluwarsa baru tidak valid' }, { status: 400 });
    }
    if (newExpiredDate === oldExpiredDate) {
      return NextResponse.json(
        { error: 'Tanggal baru sama dengan tanggal kedaluwarsa saat ini' },
        { status: 400 }
      );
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
        (e.expiredDate || '') === oldExpiredDate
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

    // Kurangi stok di tanggal lama, lalu tambahkan di tanggal baru.
    await appendLedgerEntry({
      skuName: canonicalName,
      rackId,
      qtyIn: -netQty,
      expiredDate: oldExpiredDate || undefined,
      sjNumber: '',
      remarks: `UPDATE_EXPIRY dari ${oldExpiredDate || '-'} ke ${newExpiredDate}`,
      entitas,
    });
    try {
      await appendLedgerEntry({
        skuName: canonicalName,
        rackId,
        qtyIn: netQty,
        expiredDate: newExpiredDate || undefined,
        sjNumber: '',
        remarks: `UPDATE_EXPIRY dari ${oldExpiredDate || '-'} ke ${newExpiredDate}`,
        entitas,
      });
    } catch (err) {
      // Kompensasi: kembalikan stok ke tanggal lama agar tidak hilang.
      try {
        await appendLedgerEntry({
          skuName: canonicalName,
          rackId,
          qtyIn: netQty,
          expiredDate: oldExpiredDate || undefined,
          sjNumber: '',
          remarks: `UPDATE_EXPIRY_ROLLBACK dari kegagalan ubah kedaluwarsa ke ${newExpiredDate}`,
          entitas,
        });
      } catch {
        // best effort — error asli yang lebih penting
      }
      throw err;
    }

    try {
      await logAuditAction({
        userId: session?.user?.email || 'unknown',
        action: 'UPDATE',
        entity: 'ledger',
        recordId: 'update-expiry-lot',
        oldValues: { expiredDate: oldExpiredDate || '-' },
        newValues: {
          skuName: canonicalName,
          rackId,
          qty: netQty,
          oldExpiredDate: oldExpiredDate || '-',
          newExpiredDate,
          entitas,
        },
      });
    } catch (auditErr) {
      console.error('Update expiry audit failed (non-fatal):', auditErr);
    }

    return NextResponse.json({
      success: true,
      skuName: canonicalName,
      rackId,
      qty: netQty,
      oldExpiredDate: oldExpiredDate || '-',
      newExpiredDate,
    });
  } catch (error) {
    console.error('Update expired date error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal mengubah tanggal kedaluwarsa' },
      { status: 500 }
    );
  }
}
