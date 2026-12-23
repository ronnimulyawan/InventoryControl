import { NextResponse } from 'next/server';
import { getLedger, getWarehouse, appendLedgerEntry, isStageRack } from '@/lib/db';
import { auth } from '@/lib/auth';
import { logAuditAction } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const WRITE_ROLES = ['super-admin', 'operator', 'packing-checker'];

function assertCanWrite(role: string | undefined): string | null {
  if (!role || !WRITE_ROLES.includes(role)) {
    return 'Akses ditolak: hanya Super Admin dan Stockkeeper yang dapat melakukan transfer stok';
  }
  return null;
}

/**
 * POST /api/inventory/transfer
 *
 * Memindahkan qty suatu lot dari satu rak ke rak lain (dalam entitas yang
 * sama). Tanggal kedaluwarsa lot dipertahankan agar integritas FEFO tetap.
 * Dicatat sebagai dua entry ledger: -qty di rak asal, +qty di rak tujuan,
 * remarks "TRANSFER_STOCK".
 *
 * Body: { skuName, fromRackId, toRackId, qty, expiredDate? }
 */
export async function POST(request: Request) {
  try {
    const session = await auth();
    const role = (session?.user as any)?.role as string | undefined;
    const denied = assertCanWrite(role);
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });

    const body = await request.json();
    const { skuName, fromRackId, toRackId, qty, expiredDate } = body as {
      skuName?: string;
      fromRackId?: string;
      toRackId?: string;
      qty?: number;
      expiredDate?: string;
    };

    const fromRack = String(fromRackId || '').trim();
    const toRack = String(toRackId || '').trim();
    const sku = String(skuName || '').trim();
    const transferQty = Number(qty);

    if (!sku || !fromRack || !toRack) {
      return NextResponse.json(
        { error: 'Nama barang, rak asal, dan rak tujuan wajib diisi' },
        { status: 400 }
      );
    }
    if (!Number.isFinite(transferQty) || transferQty <= 0) {
      return NextResponse.json({ error: 'Qty transfer harus lebih dari 0' }, { status: 400 });
    }
    if (fromRack.toLowerCase() === toRack.toLowerCase()) {
      return NextResponse.json(
        { error: 'Rak asal dan rak tujuan tidak boleh sama' },
        { status: 400 }
      );
    }

    const exp = expiredDate && expiredDate !== '-' ? String(expiredDate).slice(0, 10) : '';

    const [ledger, warehouse] = await Promise.all([getLedger(), getWarehouse()]);
    const rackById = new Map(warehouse.map((w) => [w.rackId, w]));

    const src = rackById.get(fromRack);
    const dst = rackById.get(toRack);
    if (!src) {
      return NextResponse.json({ error: `Rak asal ${fromRack} tidak ditemukan` }, { status: 400 });
    }
    if (!dst) {
      return NextResponse.json({ error: `Rak tujuan ${toRack} tidak ditemukan` }, { status: 400 });
    }
    if (src.status !== 'Active') {
      return NextResponse.json({ error: `Rak asal ${fromRack} tidak aktif` }, { status: 400 });
    }
    if (dst.status !== 'Active') {
      return NextResponse.json({ error: `Rak tujuan ${toRack} tidak aktif` }, { status: 400 });
    }
    if (src.entitas !== dst.entitas) {
      return NextResponse.json(
        {
          error: `Transfer antar entitas tidak diizinkan (asal ${src.entitas}, tujuan ${dst.entitas})`,
        },
        { status: 400 }
      );
    }

    // Stage racks are handled exclusively by the staging placement flow.
    if (isStageRack(fromRack) || isStageRack(toRack)) {
      return NextResponse.json(
        {
          error:
            'Transfer dari/ke rak Stage harus melalui halaman Staging Inbound (penempatan oleh Stockkeeper).',
        },
        { status: 400 }
      );
    }

    // Available qty for this lot at source rack (net from ledger).
    const skuKey = sku.trim().toLowerCase();
    const available = ledger
      .filter(
        (e) =>
          e.skuName.trim().toLowerCase() === skuKey &&
          e.rackId === fromRack &&
          (e.expiredDate || '') === exp
      )
      .reduce((sum, e) => sum + e.qtyIn, 0);

    if (transferQty > available) {
      return NextResponse.json(
        {
          error: `Qty transfer (${transferQty}) melebihi stok tersedia di rak ${fromRack} (${available})`,
        },
        { status: 400 }
      );
    }

    // Destination rack capacity — enforced only when a limit is configured
    // (maxQty null = unlimited).
    if (dst.maxQty !== null && dst.maxQty !== undefined) {
      const currentDst = ledger
        .filter((e) => e.rackId === toRack)
        .reduce((sum, e) => sum + e.qtyIn, 0);
      if (currentDst + transferQty > dst.maxQty) {
        return NextResponse.json(
          {
            error: `Rak tujuan ${toRack} melebihi batas qty (saat ini ${currentDst}, batas ${dst.maxQty}, transfer ${transferQty}). Naikkan batas di Pengaturan Rak.`,
          },
          { status: 400 }
        );
      }
    }

    const entitas = src.entitas === 'BBT' ? 'BBT' : 'BBB';

    await appendLedgerEntry({
      skuName: sku,
      rackId: fromRack,
      qtyIn: -transferQty,
      expiredDate: exp || undefined,
      remarks: `TRANSFER_STOCK ke ${toRack}`,
      entitas,
    });
    try {
      await appendLedgerEntry({
        skuName: sku,
        rackId: toRack,
        qtyIn: transferQty,
        expiredDate: exp || undefined,
        remarks: `TRANSFER_STOCK dari ${fromRack}`,
        entitas,
      });
    } catch (err) {
      // Compensate: restore source stock, then surface the failure so
      // stock never vanishes between racks.
      try {
        await appendLedgerEntry({
          skuName: sku,
          rackId: fromRack,
          qtyIn: transferQty,
          expiredDate: exp || undefined,
          remarks: `TRANSFER_STOCK_ROLLBACK dari kegagalan ke ${toRack}`,
          entitas,
        });
      } catch {
        // best effort — the original error matters more
      }
      throw err;
    }

    try {
      await logAuditAction({
        userId: session?.user?.email || 'unknown',
        action: 'INSERT',
        entity: 'ledger',
        recordId: 'transfer-stock',
        newValues: {
          skuName: sku,
          fromRackId: fromRack,
          toRackId: toRack,
          qty: transferQty,
          expiredDate: exp || '-',
          entitas,
        },
      });
    } catch (auditErr) {
      // Audit failure must not fail a transfer whose ledger entries are
      // already committed — log and continue.
      console.error('Transfer audit log failed (non-fatal):', auditErr);
    }

    return NextResponse.json({
      success: true,
      skuName: sku,
      fromRackId: fromRack,
      toRackId: toRack,
      qty: transferQty,
      expiredDate: exp || '-',
    });
  } catch (error) {
    console.error('Transfer stock error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal melakukan transfer stok' },
      { status: 500 }
    );
  }
}
