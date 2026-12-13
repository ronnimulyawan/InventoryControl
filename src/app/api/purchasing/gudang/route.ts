import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { PURCHASING_ROLES } from '@/lib/roles';
import { getGudangList, createGudang, updateGudang, deleteGudang } from '@/lib/purchasing';

export const dynamic = 'force-dynamic';

async function requirePurchasing() {
  const session = await auth();
  const email = (session?.user as any)?.email as string | undefined;
  const role = (session?.user as any)?.role as string | undefined;
  if (!email) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (!role || !PURCHASING_ROLES.includes(role)) {
    return {
      error: NextResponse.json(
        { error: 'Forbidden: hanya Super Admin dan Purchasing yang dapat membuka modul ini' },
        { status: 403 }
      ),
    };
  }
  return { email, role };
}

function requireSuperAdmin(role: string) {
  if (role !== 'super-admin') {
    return NextResponse.json(
      { error: 'Forbidden: hanya Super Admin yang dapat mengubah gudang tujuan' },
      { status: 403 }
    );
  }
  return null;
}

export async function GET() {
  const gate = await requirePurchasing();
  if ('error' in gate) return gate.error;
  try {
    return NextResponse.json(await getGudangList(false));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memuat gudang' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const gate = await requirePurchasing();
  if ('error' in gate) return gate.error;
  const denied = requireSuperAdmin(gate.role);
  if (denied) return denied;
  try {
    const body = await request.json().catch(() => ({}));
    const namaGudang = String(body?.namaGudang || '').trim();
    if (!namaGudang) {
      return NextResponse.json({ error: 'Nama gudang wajib diisi' }, { status: 400 });
    }
    const gudang = await createGudang({
      namaGudang,
      alamat: String(body?.alamat || ''),
      kota: String(body?.kota || ''),
    });
    return NextResponse.json(gudang, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal membuat gudang' },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  const gate = await requirePurchasing();
  if ('error' in gate) return gate.error;
  const denied = requireSuperAdmin(gate.role);
  if (denied) return denied;
  try {
    const body = await request.json().catch(() => ({}));
    const id = String(body?.id || '');
    if (!id) return NextResponse.json({ error: 'ID gudang wajib diisi' }, { status: 400 });
    const gudang = await updateGudang(id, {
      namaGudang: body?.namaGudang !== undefined ? String(body.namaGudang) : undefined,
      alamat: body?.alamat !== undefined ? String(body.alamat) : undefined,
      kota: body?.kota !== undefined ? String(body.kota) : undefined,
      aktif: body?.aktif !== undefined ? Boolean(body.aktif) : undefined,
    });
    return NextResponse.json(gudang);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memperbarui gudang' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const gate = await requirePurchasing();
  if ('error' in gate) return gate.error;
  const denied = requireSuperAdmin(gate.role);
  if (denied) return denied;
  try {
    const id = new URL(request.url).searchParams.get('id') || '';
    if (!id) return NextResponse.json({ error: 'ID gudang wajib diisi' }, { status: 400 });
    const result = await deleteGudang(id);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal menghapus gudang' },
      { status: 500 }
    );
  }
}
