import { NextResponse } from 'next/server';
import { getWarehouse, getRackStockTotals, setRackMaxQty, createRack, deleteRack } from '@/lib/db';
import { auth } from '@/lib/auth';
import { logAuditAction } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const WRITE_ROLES = ['super-admin', 'manager'];

function assertCanWrite(role: string | undefined): string | null {
  if (!role || !WRITE_ROLES.includes(role)) {
    return 'Akses ditolak: hanya Super Admin dan Manager yang dapat mengubah batas qty rak';
  }
  return null;
}

/**
 * GET /api/rack-settings?ent=BBB|BBT|ALL&search=
 * Daftar rak beserta batas qty (maxQty, null = tanpa batas) dan stok saat ini.
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const ent = (searchParams.get('ent') || 'ALL').toUpperCase();
    const search = (searchParams.get('search') || '').toLowerCase();

    const [warehouse, totals] = await Promise.all([
      getWarehouse(),
      getRackStockTotals(),
    ]);

    let racks = warehouse.map((w) => {
      const currentQty = totals.get(w.rackId) || 0;
      return {
        rackId: w.rackId,
        jenisLokasi: w.jenisLokasi,
        entitas: w.entitas,
        status: w.status,
        maxQty: w.maxQty,
        currentQty,
        overLimit: w.maxQty !== null && currentQty > w.maxQty,
      };
    });

    if (ent === 'BBB' || ent === 'BBT') {
      racks = racks.filter((r) => r.entitas === ent);
    }
    if (search) {
      racks = racks.filter((r) => r.rackId.toLowerCase().includes(search));
    }
    racks.sort((a, b) => a.rackId.localeCompare(b.rackId));

    return NextResponse.json({ racks });
  } catch (error) {
    console.error('Rack settings GET error:', error);
    return NextResponse.json(
      { error: 'Gagal memuat pengaturan rak' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/rack-settings  { rackId, maxQty }
 * Atur batas qty rak. maxQty null/kosong = tanpa batas (unlimited).
 * Hanya Super Admin & Manager.
 */
export async function PUT(request: Request) {
  try {
    const session = await auth();
    const role = (session?.user as any)?.role as string | undefined;
    const denied = assertCanWrite(role);
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });

    const body = await request.json();
    const rackId = String(body?.rackId || '').trim();
    const rawMax = body?.maxQty;

    if (!rackId) {
      return NextResponse.json({ error: 'rackId wajib diisi' }, { status: 400 });
    }

    let maxQty: number | null = null;
    if (rawMax !== null && rawMax !== undefined && String(rawMax).trim() !== '') {
      const n = Number(rawMax);
      if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
        return NextResponse.json(
          { error: 'Batas qty harus berupa bilangan bulat ≥ 0, atau kosong untuk tanpa batas' },
          { status: 400 }
        );
      }
      maxQty = n;
    }

    const warehouse = await getWarehouse();
    const rack = warehouse.find((w) => w.rackId === rackId);
    if (!rack) {
      return NextResponse.json({ error: `Rak ${rackId} tidak ditemukan` }, { status: 404 });
    }

    await setRackMaxQty(rackId, maxQty);

    try {
      await logAuditAction({
        userId: session?.user?.email || 'unknown',
        action: 'UPDATE',
        entity: 'physical_warehouse',
        recordId: rackId,
        oldValues: { maxQty: rack.maxQty },
        newValues: { maxQty },
      });
    } catch (auditErr) {
      console.error('Rack settings audit failed (non-fatal):', auditErr);
    }

    return NextResponse.json({
      success: true,
      rackId,
      maxQty,
      message:
        maxQty === null
          ? `Rak ${rackId}: tanpa batas qty`
          : `Rak ${rackId}: batas qty diubah menjadi ${maxQty}`,
    });
  } catch (error) {
    console.error('Rack settings PUT error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal menyimpan batas qty rak' },
      { status: 500 }
    );
  }
}

const VALID_ZONES = ['RACKING', 'FLOOR', 'CONTAINER', 'FREEZER'];

/**
 * POST /api/rack-settings  { rackId, jenisLokasi, entitas, status?, maxQty? }
 * Tambah rak baru. Hanya Super Admin & Manager.
 */
export async function POST(request: Request) {
  try {
    const session = await auth();
    const role = (session?.user as any)?.role as string | undefined;
    const denied = assertCanWrite(role);
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });

    const body = await request.json().catch(() => ({}));
    const rackId = String(body?.rackId || '').trim();
    const jenisLokasi = String(body?.jenisLokasi || 'RACKING').trim().toUpperCase();
    const entitas = String(body?.entitas || '').trim().toUpperCase();
    const status = String(body?.status || 'Active').trim() || 'Active';

    if (!rackId) {
      return NextResponse.json({ error: 'Nomor Rak wajib diisi' }, { status: 400 });
    }
    if (!VALID_ZONES.includes(jenisLokasi)) {
      return NextResponse.json(
        { error: `Jenis lokasi tidak valid. Pilih: ${VALID_ZONES.join(', ')}` },
        { status: 400 }
      );
    }
    if (entitas !== 'BBB' && entitas !== 'BBT') {
      return NextResponse.json({ error: 'Entitas wajib dipilih (BBB atau BBT)' }, { status: 400 });
    }

    let maxQty: number | null = null;
    const rawMax = body?.maxQty;
    if (rawMax !== null && rawMax !== undefined && String(rawMax).trim() !== '') {
      const n = Number(rawMax);
      if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
        return NextResponse.json(
          { error: 'Batas qty harus bilangan bulat >= 0, atau kosong untuk tanpa batas' },
          { status: 400 }
        );
      }
      maxQty = n;
    }

    const warehouse = await getWarehouse();
    const exists = warehouse.some((w) => w.rackId.toLowerCase() === rackId.toLowerCase());
    if (exists) {
      return NextResponse.json({ error: `Rak ${rackId} sudah ada` }, { status: 409 });
    }

    const created = await createRack({
      rackId,
      jenisLokasi,
      entitas: entitas as 'BBB' | 'BBT',
      status,
      maxQty,
    });

    try {
      await logAuditAction({
        userId: session?.user?.email || 'unknown',
        action: 'INSERT',
        entity: 'physical_warehouse',
        recordId: rackId,
        newValues: created as unknown as Record<string, unknown>,
      });
    } catch (auditErr) {
      console.error('Create rack audit failed (non-fatal):', auditErr);
    }

    return NextResponse.json({ success: true, rack: created }, { status: 201 });
  } catch (error) {
    console.error('Rack settings POST error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal menambah rak' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/rack-settings?rackId=...
 * Hapus rak. Ditolak bila rak masih memiliki stok bersih > 0.
 * Hanya Super Admin & Manager.
 */
export async function DELETE(request: Request) {
  try {
    const session = await auth();
    const role = (session?.user as any)?.role as string | undefined;
    const denied = assertCanWrite(role);
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });

    const { searchParams } = new URL(request.url);
    const rackId = (searchParams.get('rackId') || '').trim();
    if (!rackId) {
      return NextResponse.json({ error: 'Parameter rackId wajib diisi' }, { status: 400 });
    }

    const warehouse = await getWarehouse();
    const rack = warehouse.find((w) => w.rackId.toLowerCase() === rackId.toLowerCase());
    if (!rack) {
      return NextResponse.json({ error: `Rak ${rackId} tidak ditemukan` }, { status: 404 });
    }

    const totals = await getRackStockTotals();
    const netQty = totals.get(rack.rackId) || 0;
    if (netQty !== 0) {
      return NextResponse.json(
        {
          error: `Rak ${rack.rackId} masih memiliki stok bersih ${netQty}. Kosongkan dulu (transfer keluar / habiskan) sebelum menghapus.`,
        },
        { status: 400 }
      );
    }

    await deleteRack(rack.rackId);

    try {
      await logAuditAction({
        userId: session?.user?.email || 'unknown',
        action: 'DELETE',
        entity: 'physical_warehouse',
        recordId: rack.rackId,
        oldValues: rack as unknown as Record<string, unknown>,
      });
    } catch (auditErr) {
      console.error('Delete rack audit failed (non-fatal):', auditErr);
    }

    return NextResponse.json({ success: true, rackId: rack.rackId });
  } catch (error) {
    console.error('Rack settings DELETE error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal menghapus rak' },
      { status: 500 }
    );
  }
}
