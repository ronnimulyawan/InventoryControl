import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { PURCHASING_ROLES } from '@/lib/roles';
import { getVendors, createVendor, updateVendor, deleteVendor } from '@/lib/purchasing';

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

export async function GET() {
  const gate = await requirePurchasing();
  if ('error' in gate) return gate.error;
  try {
    return NextResponse.json(await getVendors(false));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memuat vendor' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const gate = await requirePurchasing();
  if ('error' in gate) return gate.error;
  try {
    const body = await request.json().catch(() => ({}));
    const namaVendor = String(body?.namaVendor || '').trim();
    if (!namaVendor) {
      return NextResponse.json({ error: 'Nama vendor wajib diisi' }, { status: 400 });
    }
    const vendor = await createVendor({
      namaVendor,
      alamatLengkap: String(body?.alamatLengkap || ''),
      nomorHp: String(body?.nomorHp || ''),
      email: String(body?.email || ''),
      penanggungJawab: String(body?.penanggungJawab || ''),
    });
    return NextResponse.json(vendor, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal membuat vendor' },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  const gate = await requirePurchasing();
  if ('error' in gate) return gate.error;
  try {
    const body = await request.json().catch(() => ({}));
    const id = String(body?.id || '');
    if (!id) return NextResponse.json({ error: 'ID vendor wajib diisi' }, { status: 400 });
    const vendor = await updateVendor(id, {
      namaVendor: body?.namaVendor !== undefined ? String(body.namaVendor) : undefined,
      alamatLengkap: body?.alamatLengkap !== undefined ? String(body.alamatLengkap) : undefined,
      nomorHp: body?.nomorHp !== undefined ? String(body.nomorHp) : undefined,
      email: body?.email !== undefined ? String(body.email) : undefined,
      penanggungJawab:
        body?.penanggungJawab !== undefined ? String(body.penanggungJawab) : undefined,
      aktif: body?.aktif !== undefined ? Boolean(body.aktif) : undefined,
    });
    return NextResponse.json(vendor);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memperbarui vendor' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const gate = await requirePurchasing();
  if ('error' in gate) return gate.error;
  try {
    const id = new URL(request.url).searchParams.get('id') || '';
    if (!id) return NextResponse.json({ error: 'ID vendor wajib diisi' }, { status: 400 });
    const result = await deleteVendor(id);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal menghapus vendor' },
      { status: 500 }
    );
  }
}
