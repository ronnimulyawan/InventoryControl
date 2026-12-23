import { NextResponse } from 'next/server';
import {
  getCatalog,
  ensureRackExists,
  appendLedgerEntry,
  STAGE_RACK_BY_ENTITY,
} from '@/lib/db';
import { auth } from '@/lib/auth';
import { logAuditAction } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const WRITE_ROLES = ['super-admin', 'manager', 'admin-warehouse', 'admin-logistic', 'leader-stockkeeper', 'leader-inbound', 'inbound', 'telesales-admin', 'operator', 'packing-checker', 'picker'];

function assertCanWrite(role: string | undefined): string | null {
  if (!role || !WRITE_ROLES.includes(role)) {
    return 'Akses ditolak: role Anda tidak dapat mencatat penerimaan inbound';
  }
  return null;
}

/**
 * POST /api/inbound/stage
 *
 * Langkah 1 inbound (Admin/Super Admin): catat Surat Jalan + barang + qty +
 * entitas. Barang otomatis masuk ke rak Stage entitas tersebut
 * (BBT → Stage-11, BBB → Stage-12) TANPA tanggal kedaluwarsa — tanggal
 * kedaluwarsa diisi Stockkeeper saat penempatan ke rak tujuan.
 */
export async function POST(request: Request) {
  try {
    const session = await auth();
    const role = (session?.user as any)?.role as string | undefined;
    const denied = assertCanWrite(role);
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });

    const body = await request.json().catch(() => ({}));
    const namaBarang = String(body?.namaBarang || '').trim();
    const nomorSJ = String(body?.nomorSJ || '').trim();
    const entitasRaw = String(body?.entitas || '').trim().toUpperCase();
    const totalQty = Number(body?.totalQty);
    const tanggalInbound = String(body?.tanggalInbound || '').trim();
    const remarks = String(body?.remarks || '').trim();
    const poNumber = String(body?.poNumber || '').trim().toUpperCase();

    if (!nomorSJ) {
      return NextResponse.json({ error: 'Nomor Surat Jalan (SJ) wajib diisi' }, { status: 400 });
    }
    if (!namaBarang) {
      return NextResponse.json({ error: 'Nama Barang wajib diisi' }, { status: 400 });
    }
    if (entitasRaw !== 'BBB' && entitasRaw !== 'BBT') {
      return NextResponse.json({ error: 'Entitas wajib dipilih (BBB atau BBT)' }, { status: 400 });
    }
    if (!Number.isFinite(totalQty) || totalQty <= 0) {
      return NextResponse.json({ error: 'Kuantitas harus berupa angka > 0' }, { status: 400 });
    }
    const entitas = entitasRaw as 'BBB' | 'BBT';

    const catalog = await getCatalog();
    const candidates = catalog.filter(
      (c) => c.namaBarang.trim().toLowerCase() === namaBarang.toLowerCase()
    );
    const sku = candidates.find((c) => c.entitas === entitas);
    if (!sku) {
      if (candidates.length > 0) {
        return NextResponse.json(
          {
            error: `SKU "${namaBarang}" milik entitas ${candidates[0].entitas}, tidak sesuai dengan entitas tujuan ${entitas}.`,
          },
          { status: 400 }
        );
      }
      return NextResponse.json(
        { error: `SKU "${namaBarang}" tidak ditemukan di katalog.` },
        { status: 400 }
      );
    }

    const stageRackId = STAGE_RACK_BY_ENTITY[entitas];
    await ensureRackExists(stageRackId, entitas);

    const timestamp = /^\d{4}-\d{2}-\d{2}/.test(tanggalInbound)
      ? `${tanggalInbound.slice(0, 10)}T00:00:00.000Z`
      : new Date().toISOString();

    await appendLedgerEntry({
      timestamp,
      skuName: sku.namaBarang,
      rackId: stageRackId,
      qtyIn: totalQty,
      expiredDate: undefined,
      sjNumber: nomorSJ,
      remarks: remarks ? `INBOUND_STAGE ${remarks}` : 'INBOUND_STAGE',
      entitas,
      poNumber: poNumber || undefined,
    });

    try {
      await logAuditAction({
        userId: session?.user?.email || 'unknown',
        action: 'INSERT',
        entity: 'ledger',
        recordId: 'inbound-stage',
        newValues: {
          skuName: sku.namaBarang,
          stageRackId,
          qty: totalQty,
          nomorSJ,
          poNumber: poNumber || undefined,
          entitas,
        },
      });
    } catch (auditErr) {
      console.error('Inbound stage audit failed (non-fatal):', auditErr);
    }

    return NextResponse.json({
      success: true,
      stageRackId,
      entitas,
      skuName: sku.namaBarang,
      qty: totalQty,
      nomorSJ,
      poNumber: poNumber || undefined,
      message: `Diterima di ${stageRackId} (${entitas}): ${totalQty} unit ${sku.namaBarang} via SJ ${nomorSJ}.`,
    });
  } catch (error) {
    console.error('Inbound stage error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal mencatat penerimaan inbound' },
      { status: 500 }
    );
  }
}
