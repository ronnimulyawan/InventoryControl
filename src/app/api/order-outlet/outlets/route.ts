import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import {
  getOutlets,
  createOutlet,
  updateOutlet,
  deleteOutlet,
  getOutletIdForEmail,
} from '@/lib/order-outlet';

export const dynamic = 'force-dynamic';

const READ_ROLES = ['super-admin', 'manager', 'admin-warehouse', 'picker', 'outlet'];
const WRITE_ROLES = ['super-admin', 'manager', 'admin-warehouse', 'picker'];

async function gate(roles: string[]) {
  const session = await auth();
  const email = (session?.user as any)?.email as string | undefined;
  const role = (session?.user as any)?.role as string | undefined;
  if (!email) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (!role || !roles.includes(role)) {
    return {
      error: NextResponse.json(
        { error: 'Forbidden: role Anda tidak memiliki akses ke data outlet ini' },
        { status: 403 }
      ),
    };
  }
  return { email, role };
}

export async function GET() {
  const g = await gate(READ_ROLES);
  if ('error' in g) return g.error;
  try {
    const all = await getOutlets(false);
    if (g.role === 'outlet') {
      const ownId = await getOutletIdForEmail(g.email);
      // Akun outlet terikat: hanya outletnya. Belum terikat: semua outlet aktif
      // (dipilih pada form order sebagai fallback).
      return NextResponse.json(ownId ? all.filter((o) => o.id === ownId) : all.filter((o) => o.aktif));
    }
    return NextResponse.json(all);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memuat outlet' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const g = await gate(WRITE_ROLES);
  if ('error' in g) return g.error;
  try {
    const body = await request.json().catch(() => ({}));
    const namaOutlet = String(body?.namaOutlet || '').trim();
    const entitas = String(body?.entitas || '').trim().toUpperCase();
    if (!namaOutlet) return NextResponse.json({ error: 'Nama outlet wajib diisi' }, { status: 400 });
    if (entitas !== 'BBB' && entitas !== 'BBT') {
      return NextResponse.json({ error: 'Entitas wajib BBB atau BBT' }, { status: 400 });
    }
    const outlet = await createOutlet({
      namaOutlet,
      entitas: entitas as 'BBB' | 'BBT',
      alamat: String(body?.alamat || ''),
      pic: String(body?.pic || ''),
      nomorHp: String(body?.nomorHp || ''),
    });
    return NextResponse.json(outlet, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal membuat outlet' },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  const g = await gate(WRITE_ROLES);
  if ('error' in g) return g.error;
  try {
    const body = await request.json().catch(() => ({}));
    const id = String(body?.id || '');
    if (!id) return NextResponse.json({ error: 'ID outlet wajib diisi' }, { status: 400 });
    const outlet = await updateOutlet(id, {
      namaOutlet: body?.namaOutlet !== undefined ? String(body.namaOutlet) : undefined,
      entitas:
        body?.entitas !== undefined
          ? (String(body.entitas).toUpperCase() as 'BBB' | 'BBT')
          : undefined,
      alamat: body?.alamat !== undefined ? String(body.alamat) : undefined,
      pic: body?.pic !== undefined ? String(body.pic) : undefined,
      nomorHp: body?.nomorHp !== undefined ? String(body.nomorHp) : undefined,
      aktif: body?.aktif !== undefined ? Boolean(body.aktif) : undefined,
    });
    return NextResponse.json(outlet);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memperbarui outlet' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const g = await gate(WRITE_ROLES);
  if ('error' in g) return g.error;
  try {
    const id = new URL(request.url).searchParams.get('id') || '';
    if (!id) return NextResponse.json({ error: 'ID outlet wajib diisi' }, { status: 400 });
    return NextResponse.json(await deleteOutlet(id));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal menghapus outlet' },
      { status: 500 }
    );
  }
}
